'use strict'
// TRIO_URL=https://…/ ./sm node 订单/002-豚豚搭把手/公网预填验收.cjs
// 使用新浏览器上下文新建房间，真实发起两次拆卡。不发布、不询价、不读取站点密钥。
const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const cases=[
  '音乐社彩排缺一把谱架，晚自习铃响前，梧桐小剧场侧门碰头。原说谢礼三积分，改为九个积分，谁能搭把手？',
  '社团展览缺人，能帮着清点一下展架吗？其他细节等我补。'
]
const edits=[
  {item:'搬运两把折叠谱架',place:'月湖剧场西门',deadline:'第二场彩排开始前',fee:'14'},
  {item:'清点两箱展架',place:'银杏园展厅北门',deadline:'布展结束前',fee:'12'}
]
let stage='校验入口',lastCode=0
const press=(frame,name)=>frame.locator('[data-a="'+name+'"]').first().click()
const read=frame=>frame.locator('#edit').evaluate(form=>Object.fromEntries(new FormData(form)))

async function run(){
  const site=new URL(process.env.TRIO_URL)
  assert(['https:','http:'].includes(site.protocol)&&!site.hash&&!site.username&&!site.password)
  const proxy=site.protocol==='https:'&&process.env.HTTPS_PROXY?new URL(process.env.HTTPS_PROXY):null
  const browser=await chromium.launch(proxy?{proxy:{
    server:proxy.origin,username:decodeURIComponent(proxy.username),password:decodeURIComponent(proxy.password),
    bypass:'127.0.0.1,localhost'
  }}:{})
  try{
    const ctx=await browser.newContext({locale:'zh-CN',viewport:{width:1440,height:900},serviceWorkers:'block'})
    ctx.setDefaultTimeout(15000)
    const actions=[],ids=[],originals=[]
    let unexpected=0
    await ctx.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url())
      if(url.origin!==site.origin){
        unexpected++
        return route.abort()
      }
      if(req.method()==='POST'&&url.pathname==='/api/action'){
        const {type,text,orderId,version}=req.postDataJSON()
        if(type!=='parse'||text!==cases[actions.length]||version!==0||!orderId||ids.includes(orderId)){
          unexpected++
          return route.abort()
        }
        actions.push(text)
        ids.push(orderId)
      }
      return route.continue()
    })
    const page=await ctx.newPage()
    stage='打开首页并登录三位虚拟同学'
    page.on('response',r=>{if(!r.ok())lastCode=r.status()})
    page.on('pageerror',()=>unexpected++)
    const initial=await page.goto(site.href,{waitUntil:'domcontentloaded',timeout:35000})
    assert(initial.ok())
    await press(page,'openAll')
    const b=page.frameLocator('#blue'), m=page.frameLocator('#mint'), p=page.frameLocator('#peach')
    await b.locator('#text').waitFor()
    await b.locator('.marker.here').nth(2).waitFor()
    const checkTabs=async frame=>{
      assert.match(await frame.locator('#modes [data-a=owner]').textContent(),/找人帮忙/)
      assert.match(await frame.locator('#modes [data-a=helper]').textContent(),/我来帮忙/)
      await press(frame,'helper')
      await frame.locator('#dock').getByText(/等待同学发出任务/).waitFor()
      assert.equal(await frame.locator('#edit,#offer,#compose,#orderPick').count(),0)
      assert.doesNotMatch(await frame.locator('#stream').textContent(),/谱架|展架|剧场/)
      await press(frame,'owner')
    }
    for(const [i,raw] of cases.entries()){
      stage='第 '+(i+1)+' 句提交和模型响应'
      if(i)await press(b,'newOrder')
      await b.locator('#text').fill(raw)
      const [response]=await Promise.all([
        page.waitForResponse(r=>new URL(r.url()).pathname==='/api/action'&&r.request().method()==='POST',{timeout:55000}),
        b.locator('#compose button[type=submit]').click()
      ])
      assert(response.ok())
      const {me,orders}=await response.json()
      assert.equal(me,'blue')
      assert.equal(orders.length,i+1)
      const {version,task,inference,messages}=orders.find(o=>o.task.id===ids[i])
      assert.equal(task.owner,'blue')
      assert.equal(version,1)
      assert.equal(task.status,'draft')
      assert.equal(task.raw,raw)
      assert.equal(inference.parse.source,'llm')
      assert.match(inference.parse.detail,/qwen4-max/i)
      assert.equal(messages.length,0)
      stage='第 '+(i+1)+' 句预填内容及草稿隔离'
      await b.locator('#edit').waitFor()
      assert.equal(await b.locator('#orderPick').inputValue(),ids[i])
      const got=await read(b)
      for(const k of Object.keys(edits[i]))assert.equal(got[k],String(task[k]??''))
      originals.push(got)
      if(!i){
        assert.match(got.item,/谱架/)
        assert.match(got.place,/剧场.*侧门/)
        assert.match(got.deadline,/晚自习.*前/)
        assert.equal(got.fee,'9')
      }else{
        assert.match(got.item,/展架/)
        assert.equal(got.place+got.deadline+got.fee,'')
        assert(!await b.locator('#edit').evaluate(form=>form.checkValidity()))
      }
      // 各身份的 revision 独立，不跨身份比较。等待下一次心跳核对两个收件箱。
      await Promise.all(['agent2','agent3'].map(id=>page.waitForResponse(async r=>{
        if(!r.ok()||new URL(r.url()).pathname!=='/api/presence')return false
        const s=await r.json()
        return s.me===id&&s.orders.length===0&&!JSON.stringify(s).includes(raw)
      })))
      for(const helper of [m,p]){
        await helper.locator('#text').waitFor({state:'attached'})
        assert.equal(await helper.locator('#edit,#offer,#orderPick').count(),0)
        assert.doesNotMatch(await helper.locator('#stream').textContent(),/谱架|展架|剧场/)
      }
      stage='第 '+(i+1)+' 句二次编辑和标签切换'
      for(const [k,v] of Object.entries(edits[i]))await b.locator('#edit input[name='+k+']').fill(v)
      await checkTabs(b)
      assert.deepEqual(await read(b),edits[i])
      assert(await b.locator('#edit').evaluate(form=>form.checkValidity()))
      assert.equal(actions.length,i+1)
      console.log(i?'未指定的时间、地点与报酬均留空，补齐四项后有效':'非配送任务和改口后的 9 积分预填通过，四项编辑保留')
    }
    stage='切换订单和身份，检查编辑内容不串单'
    const select=async(i,expected)=>{
      await b.locator('#orderPick').selectOption(ids[i])
      assert.equal(await b.locator('#orderPick').inputValue(),ids[i])
      assert.deepEqual(await read(b),expected[i])
      assert.equal(await b.locator('#stream .mineLine').textContent(),cases[i])
    }
    for(const i of [0,1])await select(i,edits)
    for(const [from,to,f] of [[b,'agent2',m],[m,'agent3',p],[p,'blue',b]]){
      await from.locator('#presence button[data-id="'+to+'"]').click()
      await checkTabs(f)
      if(to!=='blue'){
        assert.equal(await f.locator('#text').inputValue(),'')
        assert.equal(await f.locator('#orderPick').count(),0)
      }
    }
    assert.deepEqual(await read(b),edits[1])
    stage='刷新后按单号恢复模型原稿'
    await page.reload({waitUntil:'domcontentloaded',timeout:35000})
    await press(page,'openAll')
    await b.locator('#edit').waitFor()
    for(const i of [0,1])await select(i,originals)
    stage='检查请求范围'
    assert.deepEqual(actions,cases)
    assert.equal(unexpected,0)
    console.log('三人双标签、两笔草稿、编辑隔离和刷新恢复通过。未发布委托。')
  }finally{await browser.close()}
}
// 不输出异常堆栈、请求内容、浏览器日志、链接或令牌。
run().catch(()=>{
  console.error('未通过：'+stage+(lastCode?'，HTTP '+lastCode:''))
  process.exitCode=1
})
