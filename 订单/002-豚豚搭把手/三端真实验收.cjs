'use strict'
// Playwright 在三个独立进程中验证默认校园、跨浏览器同步和双向下单。
// 完整流程会调用真实赛方模型。仅验证会话可设置 CHECK_LOGIN=1。
const {chromium,firefox}=require('playwright')
const assert=require('node:assert/strict')
const {randomBytes}=require('node:crypto')
const fs=require('node:fs/promises')
const path=require('node:path')
const base=new URL(process.env.TRIO_URL||'http://127.0.0.1:15237/')
const proxy=base.protocol==='https:'&&process.env.HTTPS_PROXY?new URL(process.env.HTTPS_PROXY):null
const campus='V6-'+randomBytes(6).toString('hex').toUpperCase()
const browsers=[],errors=[],shots=process.env.SHOTS_DIR
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const btn=(p,key,id)=>p.locator('[data-a="'+key+'"]'+(id?'[data-id="'+id+'"]':'')+':visible').first()
const go=(p,key,id)=>btn(p,key,id).click()
const field=(p,form,name)=>p.locator('#'+form+' [name="'+name+'"]')
let step='启动'
function log(...items){step=items.join(' '); console.log(step)}
async function open(type){
  const browser=await type.launch(proxy?{proxy:{server:proxy.origin,username:decodeURIComponent(proxy.username),password:decodeURIComponent(proxy.password)}}:{})
  browsers.push(browser)
  const p=await browser.newPage({locale:'zh-CN',timezoneId:type===firefox?'Europe/Paris':'Asia/Shanghai',viewport:{width:1440,height:900}})
  p.setDefaultTimeout(35000)
  p.on('pageerror',e=>{errors.push(e.name);console.error(type.name(),e.name,String(e.message).slice(0,100))})
  const r=await p.goto(base.href,{waitUntil:'domcontentloaded'})
  assert.equal(r.status(),200)
  await p.waitForSelector('#loginForm')
  assert.equal(await p.locator('#accountPick option').count(),24)
  assert.equal(await p.locator('#station iframe, #landing iframe, iframe#blue, iframe#mint, iframe#peach').count(),0)
  return p
}
async function picture(p,name){
  if(!shots)return
  await fs.mkdir(shots,{recursive:true})
  await p.bringToFront()
  await p.evaluate(()=>document.fonts.ready)
  await sleep(350)
  await p.screenshot({path:path.join(shots,name+'.png'),animations:'disabled'})
}
async function response(p,part,fn,type){
  const [r]=await Promise.all([p.waitForResponse(r=>r.url()===base.origin+'/api/'+part&&(!type||r.request().postDataJSON()?.type===type),{timeout:65000}),fn()])
  const data=part==='logout'?{}:await r.json()
  assert.equal(r.status(),200,(type||part)+' HTTP '+r.status()+' '+(data.error||''))
  return {data,post:r.request().postDataJSON()}
}
async function login(p,id,code){
  await p.selectOption('#accountPick',id)
  await field(p,'loginForm','campus').fill(code)
  const {data}=await response(p,'presence',()=>go(p,'login'))
  assert.equal(data.me,id)
  assert.equal(data.campus,code||'MAIN')
  assert.ok(data.serverNow>0)
  assert.ok(data.online.includes(id))
  await btn(p,'owner').waitFor()
  assert.match(await btn(p,'helper').innerText(),/我来帮忙/)
  return data
}
async function logout(p){
  await response(p,'logout',()=>go(p,'logout'))
  await p.waitForSelector('#loginForm')
}
async function waitSync(p,condition){
  for(let i=0;i<9;i++){
    const {data}=await response(p,'presence',async()=>{})
    if(condition(data))return data
  }
  assert.fail(step+' 未同步')
}
async function preferences(p,preview){
  await go(p,'settings')
  await p.waitForSelector('#prefsForm')
  if(preview){
    await p.fill('#prefsText','把我接单的最低报酬设为 6 积分，其他都保持原样。')
    const {data}=await response(p,'preferences/parse',()=>go(p,'previewPreferences'))
    assert.equal(data.trace?.source,'llm')
    assert.equal(data.preferences.minFee,6)
    assert.notEqual((await waitSync(p,()=>true)).preferences.minFee,6)
    await picture(p,'接单偏好预览')
  }
  await field(p,'prefsForm','minFee').fill(preview?'6':'2')
  await field(p,'prefsForm','maxDistance').fill('4600')
  await field(p,'prefsForm','start').first().fill('00:00')
  await field(p,'prefsForm','end').first().fill('23:59')
  await p.locator('#prefsForm [name=skills][value=带饭]').check()
  const {data}=await response(p,'preferences',()=>go(p,'savePreferences'))
  assert.equal(data.preferences.minFee,preview?6:2)
  assert.equal(data.preferences.maxDistance,4600)
  await p.locator('#prefsForm').waitFor({state:'hidden'})
}
async function perform(p,type,fn){
  log('操作',type)
  const {data,post}=await response(p,'action',fn,type)
  const s=data.orders.find(o=>o.task.id===post.orderId)
  assert.ok(s,type+' 缺少订单')
  assert.ok(s.messages.every(m=>m.taskId===post.orderId&&m.from!==m.to))
  log(type,s.task.owner,s.task.status,'v'+s.task.rev)
  return s
}
const push=(p,type,id)=>perform(p,type,()=>go(p,type,id))
const submit=(p,form,type)=>perform(p,type,()=>p.locator('#'+form+' button[type=submit]').first().click())
async function pick(p,mode,id){
  if(await btn(p,mode).getAttribute('aria-pressed')!=='true')await go(p,mode)
  const options=p.locator('#orderPick option[value="'+id+'"]')
  if(await p.locator('#orderPick').isVisible()){
    await options.waitFor({state:'attached'})
    if(await p.locator('#orderPick').inputValue()!==id)await p.locator('#orderPick').selectOption(id)
  }
}
const get=(data,id)=>data.orders.find(x=>x.task.id===id)
async function main(){
  const [a,b,c]=await Promise.all([open(chromium),open(process.env.CHROMIUM_ONLY?chromium:firefox),open(chromium)])
  log('登录页',browsers.map(b=>b.version()).join(' / '))
  await picture(a,'登录页')
  await Promise.all([login(a,'blue',''),login(b,'agent2',''),login(c,'agent23',campus+'-B')])
  await Promise.all([waitSync(a,s=>s.online.includes('agent2')),waitSync(b,s=>s.online.includes('blue'))])
  assert.deepEqual((await waitSync(c,()=>true)).online,['agent23'])
  log('默认校园跨浏览器可见，单独校园隔离')
  await Promise.all([a,b,c].map(logout))
  await Promise.all([login(a,'blue',campus),login(b,'agent2',campus),login(c,'agent3',campus)])
  await Promise.all([a,b,c].map(p=>waitSync(p,s=>s.online.length===3)))
  await preferences(c,false)
  await logout(c)
  assert.equal((await login(c,'agent3',campus)).preferences.maxDistance,4600)
  assert.equal(await a.locator('#loginForm').count(),0)
  assert.equal(await b.locator('#loginForm').count(),0)
  log('退出重登、个人偏好保存、独立会话通过')
  if(!process.env.CHECK_LOGIN)await orders(a,b,c)
  await Promise.all([a,b,c].map(logout))
  assert.deepEqual(errors,[])
  log('验收通过')
}
main().catch(e=>{
  console.error(step,String(e.stack).replace(/[a-f0-9]{32,}/gi,'[隐藏]').slice(0,950))
  process.exitCode=1
}).finally(()=>Promise.allSettled(browsers.map(b=>b.close())))

async function orders(a,b,c){
  log('自然语言偏好应先预览再保存')
  await preferences(b,true)
  await a.fill('#text','能从二食堂捎一份菌菇面到三栋南门吗？2小时内送到就好，给八积分。')
  await b.fill('#text','谁方便从文印店带两张海报？90分钟内交到六栋南门，辛苦费七个积分。')
  const [d,h]=await Promise.all([submit(a,'compose','parse'),submit(b,'compose','parse')])
  const one=d.task.id,two=h.task.id
  assert.notEqual(one,two)
  for(const draft of [d,h])assert.equal(draft.inference.parse?.source,'llm')
  assert.equal(d.task.fee,8)
  assert.match(h.task.item,/海报/)
  assert.equal(d.task.timeKind,'within')
  assert.equal(d.task.deadlineAt-d.task.anchorAt,7200000)
  assert.equal(d.task.owner,'blue')
  assert.equal(h.task.owner,'agent2')
  assert.equal(d.messages.length,0)
  await field(a,'edit','item').fill('从二食堂带一份菌菇面，不加葱')
  await picture(a,'01-用户端-发单与虚拟校园步行路线')
  const [published,other]=await Promise.all([submit(a,'edit','publish'),submit(b,'edit','publish')])
  assert.equal(published.task.deadlineAt,d.task.deadlineAt)
  for(const id of ['agent2','agent3'])assert.equal(published.inference[id]?.source,'llm')
  assert.equal(other.inference.blue?.source,'llm')
  await waitSync(c,s=>get(s,one)&&get(s,two))
  await pick(c,'helper',one)
  await c.waitForSelector('#offer')
  await picture(c,'02-用户端-陈晨收到两笔委托')
  await pick(b,'helper',one)
  await field(b,'offer','fee').fill('10')
  await field(b,'offer','reason').fill('二食堂要排队，可以在南门交接。')
  await submit(b,'offer','offer')
  await go(a,'counter','agent2')
  await field(a,'counter','fee').fill('9')
  await field(a,'counter','place').fill('三栋东门')
  await field(a,'counter','deadline').fill('75分钟内')
  await field(a,'counter','reason').fill('我可以到东门等，能否早点到？')
  await submit(a,'counter','counter')
  await field(b,'offer','fee').waitFor()
  assert.equal(await field(b,'offer','fee').inputValue(),'9')
  await submit(b,'offer','offer')
  const selected=await push(a,'accept','agent2')
  assert.equal(selected.task.status,'reconfirm')
  assert.equal(selected.task.place,'三栋东门')
  assert.equal(selected.task.fee,9)
  assert.equal(selected.task.deadlineAt-selected.task.anchorAt,4500000)
  async function sign(owner,helper,order){
    const sig=await push(owner,'approve','blue')
    assert.equal(sig.task.status,'reconfirm')
    await waitSync(helper,s=>get(s,order)?.task.approvals.blue)
    const signed=await push(helper,'approve','helper')
    assert.equal(signed.task.status,'agreed')
    assert.deepEqual(signed.task.approvals,{blue:true,helper:true})
    await waitSync(owner,s=>get(s,order)?.task.status==='agreed')
  }
  await sign(a,b,one)
  await go(a,'edit')
  await field(a,'edit','place').fill('四栋西门')
  await field(a,'edit','reason').fill('临时换教室了，能改到四栋吗？')
  const revised=await submit(a,'edit','revise')
  assert.equal(revised.task.rev,selected.task.rev+1)
  assert.deepEqual(revised.task.approvals,{blue:false,helper:false})
  await btn(b,'rejectRevision').waitFor()
  await picture(b,'03-用户端-小乔核对改约')
  await push(b,'rejectRevision')
  await waitSync(c,s=>get(s,one)?.task.status==='matching')
  await pick(c,'helper',one)
  await field(c,'offer','fee').fill('11')
  const again=await submit(c,'offer','offer')
  assert.equal(again.task.place,'四栋西门')
  await push(a,'accept','agent3')
  await sign(a,c,one)
  await push(c,'pickup')
  await field(c,'delayForm','text').fill('西门临时绕行，预计多走三分钟。')
  await perform(c,'delay',()=>c.locator('#delayForm button').click())
  await push(c,'deliver')
  await push(a,'receive')
  async function rate(owner,helper,id){
    await go(owner,'star','blue5')
    await push(owner,'rate')
    await waitSync(helper,s=>get(s,id)?.task.ratings.blue===5)
    await go(helper,'star','helper4')
    const done=await push(helper,'rate')
    assert.equal(done.task.status,'done')
  }
  await rate(a,c,one)
  await pick(a,'helper',two)
  await field(a,'offer','fee').fill('7')
  await submit(a,'offer','offer')
  await pick(b,'owner',two)
  await push(b,'accept','blue')
  await sign(b,a,two)
  await push(a,'pickup')
  await push(a,'deliver')
  await push(b,'receive')
  await rate(b,a,two)
  await logout(a)
  const saved=await login(a,'blue',campus)
  for(const id of [one,two]){
    assert.equal(get(saved,id).task.status,'done')
    assert.deepEqual(get(saved,id).task.ratings,{blue:5,helper:4})
  }
  assert.equal(get(saved,one).task.helper,'agent3')
  assert.equal(get(saved,one).task.fee,11)
  const history=get(saved,one).messages
  for(const kind of ['REQUEST','PROPOSE','COUNTER','ACCEPT','REVISE','DECLINE','PICKUP','DELAY','DELIVER','RECEIVE','RATE'])
    assert.ok(history.some(m=>m.type===kind),'缺少消息 '+kind)
  const calls=history.filter(m=>m.type==='CONSULT'&&m.trace?.source==='llm')
  assert.ok(calls.length>=3)
  assert.ok(new Set(calls.map(m=>m.trace.requestId)).size>=3)
  await pick(a,'owner',one)
  await go(a,'json')
  await a.locator('#drawer summary').first().click()
  await a.locator('#drawer pre').first().waitFor()
  await picture(a,'04-用户端-逐单协商与协议回执')
  assert.deepEqual((await a.locator('#drawer pre').allTextContents()).map(t=>JSON.parse(t)),history)
  await a.keyboard.press('Escape')
  log('双单完成，第一单协议记录',history.length,'条、独立评估',calls.length,'次')
}
