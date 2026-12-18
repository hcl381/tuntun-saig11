'use strict'
// TRIO_URL=https://…/ ./sm node 订单/002-豚豚搭把手/退出登录验收.cjs
// 仅创建临时演示房间并登录、续租、退出；浏览器禁止业务写入与模型请求。
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
let stage='检查入口',lastCode=0
const people={blue:'小满',agent2:'小乔',agent3:'陈晨'}
const sites={blue:'blue',agent2:'mint',agent3:'peach'}
const draft='社团排练缺两把折叠谱架，有没有同学愿意帮忙？'
const btn=(frame,action)=>frame.locator('[data-a="'+action+'"]').first()
const frameOf=(page,id)=>page.frameLocator('iframe#'+sites[id])
async function until(check){
  for(let i=0;i<100;i++){
    if(await check())return
    await new Promise(resolve=>setTimeout(resolve,150))
  }
  throw Error('同步超时')
}
async function header(frame,id){
  await frame.locator('#chatTop').getByText(new RegExp(people[id])).first().waitFor()
  const items=await frame.locator('#links button,#links a').evaluateAll(nodes=>
    nodes.map(el=>[el.dataset.a,el.textContent.replace(/\s/g,'')]))
  assert.deepEqual(items,[['people','同学档案'],['logout','退出登录']])
  await frame.locator('#text').waitFor()
}
async function run(){
  const base=new URL(process.env.TRIO_URL||'http://127.0.0.1:15237/')
  assert(['https:','http:'].includes(base.protocol)&&!base.hash&&!base.username&&!base.password)
  const proxy=base.protocol==='https:'&&process.env.HTTPS_PROXY?new URL(process.env.HTTPS_PROXY):null
  const browser=await chromium.launch(proxy?{proxy:{
    server:proxy.origin,username:decodeURIComponent(proxy.username),password:decodeURIComponent(proxy.password),
    bypass:'127.0.0.1,localhost'
  }}:{})
  try{
    const ctx=await browser.newContext({locale:'zh-CN',timezoneId:'Asia/Shanghai',viewport:{width:1440,height:900},serviceWorkers:'block'})
    ctx.setDefaultTimeout(18000)
    let violations=0,exceptions=0
    await ctx.route('**/*',route=>{
      const req=route.request(),u=new URL(req.url())
      if(u.origin===base.origin&&(
          (req.method()==='GET'&&(!u.pathname.startsWith('/api/')||['/api/state','/api/status'].includes(u.pathname)))||
          (req.method()==='POST'&&['/api/room','/api/login','/api/presence'].includes(u.pathname))
      ))return route.continue()
      violations++
      return route.abort()
    })
    ctx.on('page',page=>page.on('pageerror',()=>exceptions++))
    ctx.on('response',response=>{if(!response.ok()&&new URL(response.url()).pathname.startsWith('/api/'))lastCode=response.status()})
    const home=await ctx.newPage()
    stage='新房间入口'
    assert.equal((await home.goto(base.href,{waitUntil:'domcontentloaded',timeout:35000})).status(),200)
    await btn(home,'openAll').waitFor()
    const idsOf=ids=>ids.slice().sort().join(',')
    // 只读取续租回执中的公开身份和在线列表，不打印登录回执或请求头。
    const pulse=async(action,id,leave)=>{
      const [response]=await Promise.all([
        ctx.waitForEvent('response',{predicate:async res=>{
          if(!res.ok()||new URL(res.url()).pathname!=='/api/presence')return false
          if(Boolean(res.request().postDataJSON().leave)!==leave)return false
          return (await res.json()).me===id
        }}),action()
      ])
      const {online}=await response.json()
      assert.equal(online.includes(id),!leave)
    }
    async function live(ids,frames=[]){
      const names=ids.map(id=>people[id]).sort()
      await until(async()=>{
        const labels=await home.locator('#presence .live').allTextContents()
        const visible=labels.map(text=>text.split(/\s/)[0]).sort()
        if(idsOf(visible)!==idsOf(names))return false
        for(const f of frames){
          const markers=await f.locator('.marker.here').evaluateAll(nodes=>nodes.map(n=>n.dataset.id))
          if(idsOf(markers)!==idsOf(ids))return false
        }
        return true
      })
    }
    const login=async(win,id)=>{
      await pulse(()=>btn(win,'login').click(),id,false)
      const frame=frameOf(win,id)
      await header(frame,id)
      return frame
    }
    const popup=async id=>{
      const [win]=await Promise.all([ctx.waitForEvent('page'),home.locator('[data-pop="'+sites[id]+'"]').first().click()])
      await win.waitForLoadState('domcontentloaded')
      return [win,await login(win,id)]
    }
    stage='独立打开小满，核对右上角'
    const [blueWin,b]=await popup('blue')
    await b.locator('#text').fill(draft)
    await live(['blue'],[b])
    stage='独立打开陈晨，核对同学档案与在线人数'
    const [win,chen]=await popup('agent3')
    await live(['blue','agent3'],[b,chen])
    await btn(chen,'people').click()
    await chen.locator('#drawer #person-agent23').waitFor({state:'attached'})
    await btn(chen,'close').click()
    const unchanged=async()=>{
      assert(!win.isClosed()&&!blueWin.isClosed())
      assert.equal(ctx.pages().length,3)
      assert.equal(await b.locator('#text').inputValue(),draft)
      // 公网托管层也可能创建空白框架，只有带 profile 的才是身份页面。
      assert.equal(await home.locator('iframe[data-profile]').count(),0)
    }
    async function exit(frame,id){
      await pulse(()=>btn(frame,'logout').click(),id,true)
      await win.locator('#landing #identityPick').waitFor()
      await win.locator('#landing [data-a=login]').waitFor()
      assert(await win.locator('#identityPick').isEnabled())
      assert(await btn(win,'login').isEnabled())
      assert.equal(await win.locator('iframe').count(),0)
      await live(['blue'],[b])
      await unchanged()
    }
    let current=chen
    for(const [from,to] of [['agent3','agent2'],['agent2','agent3']]){
      stage=people[from]+'退出，独立窗口保留在登录页'
      await current.locator('#text').fill('只属于'+people[from]+'的未发送内容')
      await exit(current,from)
      stage='原窗口改用'+people[to]+'登录'
      await win.locator('#identityPick').selectOption(to)
      assert.equal(await win.locator('#identityPick').inputValue(),to)
      assert((await btn(win,'login').innerText()).includes(people[to]))
      current=await login(win,to)
      assert.equal(await current.locator('#text').inputValue(),'')
      await live(['blue',to],[b,current])
      await unchanged()
    }
    console.log('独立页原窗陈晨 → 小乔 → 陈晨，在线人数 2 → 1 → 2 → 1 → 2，小满草稿未丢失')
    stage='退出两位独立身份，确认无隐藏登录'
    await exit(current,'agent3')
    await pulse(()=>btn(b,'logout').click(),'blue',true)
    await blueWin.locator('#identityPick').waitFor()
    await live([])
    await win.close()
    await blueWin.close()
    stage='普通入口退出回选人页'
    await home.locator('.pick[data-site=mint]').click()
    const regular=await login(home,'agent2')
    await pulse(()=>btn(regular,'logout').click(),'agent2',true)
    await btn(home,'openAll').waitFor()
    await home.locator('#extraId').waitFor()
    assert.equal(await home.locator('iframe[data-profile]').count(),0)
    await live([])
    stage='一键三人登录并切换身份'
    await btn(home,'openAll').click()
    const ids=['blue','agent2','agent3']
    const frames=ids.map(id=>frameOf(home,id))
    await header(frames[0],'blue')
    await live(ids,frames)
    for(const [from,to] of [['blue','agent2'],['agent2','agent3'],['agent3','blue']]){
      await frameOf(home,from).locator('#presence button[data-id="'+to+'"]').click()
      await header(frameOf(home,to),to)
    }
    assert.equal(ctx.pages().length,1)
    assert.equal(exceptions,0)
    assert.equal(violations,0)
    assert.equal(lastCode,0)
    console.log('普通入口退出回选人页，一键三人和切换身份通过；无订单或模型请求')
    await ctx.close()
  }finally{await browser.close()}
}
run().catch(()=>{
  console.error('未通过：'+stage+(lastCode?'，HTTP '+lastCode:''))
  process.exitCode=1
})
