// ./sm node 订单/002-豚豚搭把手/登录交叉验收.mjs
// 实际网页、Worker 及房间逻辑，存储和赛方响应均在内存。不会调用外部服务。
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,unlinkSync,rmdirSync} from 'node:fs'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import bundle from '../../成果/002-豚豚搭把手/三人版/build-worker.cjs'
import {preview} from './公网预验.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const dir=mkdtempSync(join(tmpdir(),'login-test-')),out=join(dir,'index.html')
execFileSync(process.execPath,[fileURLToPath(new URL('免安装打包.cjs',import.meta.url)),'--web',out])
const source=bundle(readFileSync(out,'utf8'))
unlinkSync(out);rmdirSync(dir)
let calls=0
globalThis.fetch=async()=>{
  calls++
  const card={item:'从活动中心借折叠桌',place:'东门咖啡厅',deadline:'明早',fee:9}
  return Response.json({id:crypto.randomUUID(),model:'qwen4-max',choices:[{message:{content:JSON.stringify(card)}}]})
}
const browser=await chromium.launch()
const server=await preview(source,0,'test-only')
const base='http://127.0.0.1:'+server.address().port
const frame=(w,site)=>w.frameLocator('#'+site)
const login=w=>w.locator('[data-a=login]').click()
const leave=async(w,site)=>{
  await frame(w,site).locator('[data-a=logout]').click()
  await w.locator('#identityPick').waitFor()
}
async function open(page,site,enter=true){
  const [w]=await Promise.all([page.waitForEvent('popup'),page.locator('[data-pop='+site+']').click()])
  if(enter){await login(w);await frame(w,site).locator('#text').waitFor()}
  return w
}
async function room(){
  const ctx=await browser.newContext()
  ctx.setDefaultTimeout(8000)
  const page=await ctx.newPage()
  await page.goto(base)
  return page
}
try{
  const page=await room()
  const bl=await open(page,'blue'),mi=await open(page,'mint'),pe=await open(page,'peach')
  const b=frame(bl,'blue'),m=frame(mi,'mint'),p=frame(pe,'peach')
  await m.locator('#text').fill('小乔暂存')
  await p.locator('#text').fill('陈晨暂存')
  await b.locator('#text').fill('活动中心帮借一张折叠桌，明早交到东门咖啡厅，酬劳九分')
  await b.locator('#compose button[type=submit]').click()
  await b.locator('#edit').waitFor()
  await leave(bl,'blue')
  assert.equal(await bl.locator('#identityPick option:is([value=agent2],[value=agent3])').count(),0)
  await login(bl);await b.locator('#edit').waitFor()
  await leave(bl,'blue')
  await bl.locator('#identityPick').selectOption('agent4')
  await login(bl);await frame(bl,'agent4').locator('#text').waitFor()
  await leave(bl,'agent4')
  await bl.locator('#identityPick').selectOption('blue')
  await login(bl);await b.locator('#edit').waitFor()
  assert.equal(calls,1)
  assert.equal(await m.locator('#text').inputValue(),'小乔暂存')
  assert.equal(await p.locator('#text').inputValue(),'陈晨暂存')
  console.log('通过：独立页退出、原窗重登、换人再换回，原单和其他窗口草稿保留')
  const hold=Promise.withResolvers(),release=Promise.withResolvers()
  let old,renewed=0
  await page.route('**/api/presence',async route=>{
    const r=route.request(),ticket=r.headers().authorization
    if(!ticket.includes('_agent2_')||r.postDataJSON().leave)return route.continue()
    if(!old){
      old=ticket
      const res=await route.fetch()
      hold.resolve();await release.promise
      return route.fulfill({response:res})
    }
    if(ticket!==old)renewed++
    return route.continue()
  })
  await Promise.race([hold.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('未等到心跳')),8000).unref())])
  await leave(mi,'mint');await login(mi);await m.locator('#text').waitFor()
  release.resolve()
  await page.waitForTimeout(7000)
  assert(renewed>=3,'旧心跳清除了新登录会话的刷新定时器')
  assert.equal(await p.locator('#text').inputValue(),'陈晨暂存')
  console.log('通过：放行旧会话延迟响应后，新登录及后续心跳合计',renewed,'次')
  await page.context().close()
  const main=await room(),pop=await open(main,'mint',false)
  await main.locator('[data-site=mint]').click()
  const gate=Promise.withResolvers()
  await main.route('**/api/presence',async route=>{
    await gate.promise
    await route.fulfill({status:503,json:{error:'测试首次登录失败'}})
  },{times:1})
  await Promise.all([main.waitForRequest('**/api/presence'),login(pop)])
  await login(main)
  gate.resolve()
  for(const w of [main,pop]){
    await w.getByText('测试首次登录失败').waitFor()
    assert.equal(await w.locator('iframe').count(),0)
  }
  await Promise.all([login(main),login(pop)])
  for(const w of [main,pop])await frame(w,'mint').locator('#text').waitFor()
  await leave(pop,'mint')
  assert(await frame(main,'mint').locator('#text').isVisible())
  console.log('通过：同一身份并发首次登录失败后两窗均可重试，注销独立窗不清退主窗')
}finally{server.close();await browser.close()}
