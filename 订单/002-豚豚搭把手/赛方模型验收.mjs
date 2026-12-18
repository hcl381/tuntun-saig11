// node 订单/002-豚豚搭把手/赛方模型验收.mjs
// 仅使用本地构造的 OpenAI 兼容响应，不读取任何真实凭据。语义质量需另测赛方网关。
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import campus from '../../成果/002-豚豚搭把手/三人版/parse.cjs'
import bundle from '../../成果/002-豚豚搭把手/三人版/build-worker.cjs'
import {parse,advise,ModelError} from '../../成果/002-豚豚搭把手/三人版/saig.mjs'
const load=source=>import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
const html='<!doctype html><html lang="zh"><body>$& $1 一张真实页面</body></html>'
const source=bundle(html)
const {createEngine,default:worker}=await load(source+'\nexport {createEngine}')
const env={SAIG_API_KEY:'unit-test-only'}
const raw='器材室那把谱架帮我捎到排练厅，哦改下，给我放小剧场侧门。彩排前就行，买的时候三十五，辛苦你七个点。'
const terms={item:'从器材室取谱架',place:'小剧场侧门',deadline:'彩排前',fee:7}
const food={item:'从二食堂带份蒸饺',place:'三栋楼下',deadline:'45分钟内',fee:5}
const requests=[],prompts=[]
const realFetch=globalThis.fetch
const format=(content,meta={id:'up-test-7',model:'qwen4-max'},finish_reason='stop',extra={})=>
  Response.json({...meta,choices:[{finish_reason,message:{role:'assistant',content,...extra}}]})
const reply=(result,id)=>format(JSON.stringify(result),{id,model:'qwen4-max'})
let respond
globalThis.fetch=async (url,init)=>{
  assert.equal(url,'https://llm.markyin.com/v1/chat/completions')
  assert.equal(init.method,'POST')
  assert.equal(init.redirect,'manual')
  assert.equal(init.headers.Authorization,'Bearer '+env.SAIG_API_KEY)
  const body=JSON.parse(init.body)
  assert.equal(body.model,'qwen4-max')
  assert.equal(body.stream,false)
  assert.equal(body.max_tokens,1024)
  assert.deepEqual(body.messages.map(m=>m.role),['system','user'])
  const data=JSON.parse(body.messages[1].content)
  requests.push(data)
  prompts.push(body.messages[0].content)
  return respond(data)
}
function fails(status){
  return error=>error instanceof ModelError && error.status===status && !error.message.includes(env.SAIG_API_KEY)
}
try {
  respond=()=>format('<think>测试</think>\n```json\n'+JSON.stringify(terms)+'\n```')
  const first=await parse(raw,env)
  assert.deepEqual(first.terms,terms)
  assert.deepEqual(requests,[{raw}])
  assert.equal(first.trace.requestId,'sha256:'+createHash('sha256').update('up-test-7').digest('hex').slice(0,16))
  assert.equal(first.trace.model,'qwen4-max')
  assert.equal(first.trace.source,'llm')
  const partial={item:'校对两段展览介绍',place:'',deadline:'',fee:null}
  respond=()=>reply(partial)
  const second=await parse('两段展览介绍能帮忙校对不',env)
  assert.deepEqual(second.terms,partial)
  assert.match(second.trace.requestId,/^local:/)
  const count=requests.length
  for(const text of ['','X'.repeat(601),'手机号 138 0000 0000','取件码 123','https://example.invalid','<img>']){
    await assert.rejects(parse(text,env),fails(422))
  }
  await assert.rejects(parse(raw,{}),fails(503))
  assert.equal(requests.length,count)
  for (const bad of [{},{...terms,extra:1},{...terms,item:env.SAIG_API_KEY},{...terms,item:'<b>'},
    {...terms,place:null},{...terms,deadline:'明'.repeat(41)},...['7',1.5,0,51].map(fee=>({...terms,fee}))]) {
    respond=()=>reply(bad)
    await assert.rejects(parse(raw,env),fails(502))
  }
  for (const [code,fn] of [
    [502,()=>format('not json')],[502,()=>Response.json({choices:[]})],
    [502,()=>format(JSON.stringify(terms),{},'length')],[502,()=>format('{}',{},'stop',{tool_calls:[{}]})],
    [502,()=>new Response('x'.repeat(65537))],[502,()=>new Response(env.SAIG_API_KEY,{status:302})],
    [502,()=>new Response(env.SAIG_API_KEY,{status:500})],[429,()=>new Response(null,{status:429})],
    [504,()=>{throw new DOMException('timeout','AbortError')}],[502,()=>{throw new Error(env.SAIG_API_KEY)}]
  ]) {
    respond=fn
    await assert.rejects(parse(raw,env),fails(code))
  }
  console.log('通过：四项原样返回、缺项留空、上游摘要、本地标识、安全输入、异常脱敏及无规则回填')
  const reserve=[],engine=createEngine(env,async kind=>{reserve.push(kind)})
  const online=['blue','agent2','agent3']
  engine.restoreState(null,online)
  const speak={
    agent2:{text:'常去三栋，正好在常用空闲时段，建议报价。',recommendation:'offer',fee:6},
    agent3:{text:'能说说二食堂哪家窗口吗？',recommendation:'clarify',fee:5}
  }
  const before=requests.length
  respond=data=>data.profile?reply(speak[data.profile.id],'advice-'+data.profile.id):reply(food,'draft-1')
  await engine.act({type:'parse',version:0,text:'麻烦从二食堂带份蒸饺，45分钟内到三栋楼下，给你五分'},'blue')
  assert.equal(engine.snapshot('blue').task.item,food.item)
  assert.equal(engine.snapshot('agent2').task,null)
  assert.equal(createEngine(env).snapshot('blue').task,null)
  await engine.act({type:'publish',version:1,...food},'blue')
  await engine.flush()
  const state=engine.snapshot('blue')
  assert.equal(state.task.status,'matching')
  assert.deepEqual(reserve,['parse','advise','advise'])
  assert.equal(requests.length,before+3)
  const consult=state.messages.filter(m=>m.type==='CONSULT')
  assert.equal(consult.length,2)
  assert.notEqual(consult[0].trace.requestId,consult[1].trace.requestId)
  assert(!state.messages.some(m=>['PROPOSE','ACCEPT'].includes(m.type)))
  for(const c of state.task.candidates){
    assert.equal(c.status,'pending')
    assert.equal(c.fee,speak[c.id].fee)
    assert.equal(c.recommendation,speak[c.id].recommendation)
    const req=requests.slice(before).find(r=>r.profile?.id===c.id)
    assert.deepEqual(req.terms,food)
    assert.deepEqual(Object.keys(req.profile).sort(),['building','free','id','personality','rule','skills'])
    assert(!Object.hasOwn(req,'raw'))
  }
  const profile=state.people.find(p=>p.id==='agent2')
  for(const bad of [{...speak.agent2,fee:0},{...speak.agent2,recommendation:'accept'},
    {...speak.agent2,text:'主人已经确认接单'},{...speak.agent2,approve:true}]) {
    respond=()=>reply(bad)
    await assert.rejects(advise(profile,food,6,env),fails(502))
  }
  {
    const appointments={preferences:{note:'独有欢唱排练',minFee:5,slots:[{start:'12:01',end:'12:24'}]}}
    for(const firstFailure of [
      ()=>new Response(null,{status:503}),()=>new Response(null,{status:408}),
      ()=>{throw new TypeError('network')},()=>{throw new DOMException('timeout','AbortError')},
      ()=>format('not-json'),()=>reply({...speak.agent2,fee:4}),
      ()=>reply({...speak.agent2,text:'独有欢唱排练'}),()=>reply({...speak.agent2,text:'12:01有空'})
    ]){
      let calls=0,holds=0
      respond=()=>++calls===1?firstFailure():reply(speak.agent2,'second-accepted')
      const valid=await advise(profile,food,6,env,()=>{holds++},[],appointments)
      assert.equal(valid.trace.requestId,'sha256:'+createHash('sha256').update('second-accepted').digest('hex').slice(0,16))
      assert.equal(valid.text,speak.agent2.text)
      assert.deepEqual([calls,holds],[2,1])
      assert.match(prompts.at(-1),/私人日程/)
      assert(!prompts.at(-1).includes('独有欢唱排练'))
      assert.deepEqual(requests.at(-1),requests.at(-2))
    }
    for(const status of [302,400,401,403,422,429]){
      let calls=0
      respond=()=>{calls++;return new Response(null,{status})}
      await assert.rejects(advise(profile,food,6,env),fails(status===429?429:502))
      assert.equal(calls,1)
    }
    const baseline=requests.length
    let denied=0
    const gate=()=>{denied++;throw new ModelError(502,'锁冲突',true)}
    await assert.rejects(advise(profile,food,6,env,gate),fails(502))
    await assert.rejects(advise(profile,food,0,env,gate),fails(422))
    await assert.rejects(advise(profile,food,6,{},gate),fails(503))
    assert.equal(denied,1)
    assert.equal(requests.length,baseline)
    const poster={item:'从文印店带两张海报',place:'六栋南门',deadline:'90分钟内',fee:7}
    const blue=createEngine(env)
    blue.restoreState(null,['agent2','blue'],{owner:'agent2',now:Date.parse('2027-04-12T16:20:00+08:00')})
    const incoming=[]
    respond=data=>{
      if(!data.profile)return reply(poster)
      incoming.push(data)
      return reply({text:incoming.length===1?'我通常11:30有空':'打印不太熟悉，能确认海报已经印好了吗？',fee:7,recommendation:'clarify'})
    }
    await blue.act({type:'parse',text:'从文印店带两张海报到六栋南门，90分钟内7积分',version:0},'agent2')
    await blue.act({type:'publish',...poster,version:1},'agent2')
    await blue.flush()
    assert.equal(incoming.length,2)
    assert.equal(incoming[0].profile.id,'blue')
    assert.deepEqual(incoming[0].decision,{available:false,blocked:false,skilled:false})
    assert(incoming[0].risks.includes('不在常用时段'))
    assert(!/11:30|13:30|slots|exceptions/.test(JSON.stringify(incoming)))
    assert.equal(blue.snapshot('agent2').inference.blue.source,'llm')
    assert.deepEqual(blue.snapshot('agent2').messages.map(m=>m.type),['REQUEST','CONSULT'])
    const held=[],pair=createEngine(env,kind=>held.push(kind))
    pair.restoreState(null,online)
    const attempts={agent2:0,agent3:0}
    respond=data=>{
      if(!data.profile)return reply(food)
      const id=data.profile.id
      attempts[id]++
      if(id==='agent2'&&attempts[id]===2)return reply(speak.agent2,'only-success')
      return reply({...speak[id],text:'主人已经确认接单'})
    }
    await pair.act({type:'parse',text:'请帮我取蒸饺',version:0},'blue')
    await pair.act({type:'publish',...food,version:1},'blue')
    await pair.flush()
    const result=pair.snapshot('blue')
    assert.deepEqual(attempts,{agent2:2,agent3:2})
    assert.deepEqual(held,['parse','advise','advise'])
    assert.deepEqual(result.messages.map(m=>m.type),['REQUEST','REQUEST','CONSULT'])
    assert.equal(result.messages.at(-1).from,'agent2')
    assert.equal(result.inference.agent3.source,'unavailable')
    assert.equal(result.task.candidates.find(c=>c.id==='agent3').fee,null)
    console.log('通过：瞬态故障与不安全建议最多重试一次，单次预占、无重复消息、无虚假建议，认证或限流错误不重试')
  }
  const locks=[]
  for(const [config,text] of [[env,'口令不是真实资料'],[{},raw]]){
    const invalid=createEngine(config,kind=>locks.push(kind))
    await invalid.act({type:'parse',version:0,text},'blue')
    assert.equal(invalid.snapshot('blue').inference.parse.source,'manual')
  }
  assert.deepEqual(locks,[],'本地未通过检查的输入或缺少配置不得占用模型锁')
  const denied=createEngine(env,async ()=>{throw Error('房间正在处理其他动作')})
  const blockedAt=requests.length
  await denied.act({type:'parse',version:0,text:raw},'blue')
  assert.equal(requests.length,blockedAt)
  assert.equal(denied.snapshot('blue').task.item,'')
  assert.equal(denied.snapshot('blue').inference.parse.source,'manual')
  console.log('通过：每实例状态隔离、无效输入不占用锁、调用前拦截冲突、两份独立请求与建议、无代签、拒绝越权输出')
  {
    const origin='https://demo.invalid'
    const run=(path,headers={},method='POST')=>worker.fetch(new Request(origin+path,{
      method,headers:{origin,'content-type':'application/json',...headers},body:method==='GET'?undefined:'{}'
    }),{BUCKET:{},DB:{}}, {})
    assert.equal(await (await run('/',{},'GET')).text(),html)
    assert.equal((await run('/api/login',{origin:'https://else.invalid'})).status,403)
    assert.equal((await run('/api/login',{'content-type':'text/plain'})).status,415)
    for(const path of ['/api/draft','/api/advise'])assert.equal((await run(path)).status,404)
    assert.equal(requests.length,blockedAt)
    console.log('通过：生产打包、页面内联、同源与 JSON 校验、模型无独立公开路由')
  }
  // V5：所有身份轮流发起、接单，角色字段 blue 表示当单发起方。
  terms.deadline='两小时内'
  const ids=state.people.map(p=>p.id)
  const accepted={text:'可以按新时限走吗？',fee:8,recommendation:'clarify'}
  respond=data=>reply(data.profile?accepted:terms,crypto.randomUUID())
  function order(owner,online,busy={}){
    const instance=createEngine(env)
    const id=crypto.randomUUID()
    instance.restoreState(null,online,{id,owner,busy})
    const view=(who=owner)=>instance.snapshot(who)
    async function act(me,type,args={}){
      await instance.act({orderId:id,version:view().version,type,...args},me)
      await instance.flush()
      return view(me)
    }
    return {instance,owner,id,act,view}
  }
  const ring=await Promise.all(ids.map(async(owner,i)=>{
    const helper=ids[(i+1)%ids.length],other=ids[(i+2)%ids.length]
    const job=order(owner,[owner,helper])
    const {act,view,id}=job
    await act(owner,'parse',{text:raw,owner:other})
    assert.equal(view().task.owner,owner)
    assert.equal(view().task.id,id)
    assert.equal(view(helper).task,null)
    await assert.rejects(act(helper,'publish',terms),{status:403})
    await assert.rejects(act(owner,'publish',{...terms,orderId:crypto.randomUUID()}),{status:409})
    await act(owner,'publish',terms)
    assert.equal(view().task.match.rows.length,23)
    assert(!view().task.match.rows.some(row=>row.id===owner))
    assert.deepEqual(view().task.candidates.map(row=>row.id),[helper])
    assert.equal(view(helper).task.raw,'')
    assert.equal(view(other).task,null)
    assert.equal(view(helper).inference[helper].source,'llm')
    assert.deepEqual(view().messages.map(({type,from,to})=>[type,from,to]),
      [['REQUEST',owner,helper],['CONSULT',helper,owner]])
    await assert.rejects(act(owner,'offer',{id:owner,fee:7}),{status:403})
    await assert.rejects(act(other,'offer',{id:helper,fee:7}),{status:403})
    await assert.rejects(act(owner,'accept',{id:helper}),{status:409})
    await act(helper,'offer',{id:helper,fee:10})
    await act(owner,'accept',{id:helper})
    assert.equal(view().task.fee,10)
    await act(owner,'revise',{...terms,place:'演奏厅西侧'})
    assert.deepEqual(view().task.approvals,{blue:false,helper:false})
    await assert.rejects(act(helper,'approve',{role:'blue'}),{status:403})
    await act(owner,'approve',{role:'blue'})
    await act(helper,'approve',{role:'helper'})
    await act(helper,'pickup')
    await act(helper,'deliver')
    await act(owner,'receive')
    await act(owner,'rate',{role:'blue',stars:4})
    await act(helper,'rate',{role:'helper',stars:5})
    assert.equal(view().task.status,'done')
    assert.deepEqual(view().task.ratings,{blue:4,helper:5})
    for(const message of view().messages){
      assert.equal(message.taskId,id)
      assert.deepEqual([message.from,message.to].sort(),[owner,helper].sort())
    }
    return job
  }))
  assert.equal(new Set(ring.map(j=>j.id)).size,24)
  const senders=new Set(requests.flatMap(r=>r.requester?[r.requester.id]:[]))
  assert.equal(senders.size,24)
  console.log('通过：24 人各自发起和接单、并发独立成交、改约双签及互评，拒绝自接、越权和跨单请求')
  const previous=ring[0].instance.exportState()
  delete previous.task.owner
  const migrated=createEngine(env)
  migrated.restoreState(previous,[])
  assert.deepEqual(migrated.exportState(),ring[0].instance.exportState())
  assert.throws(()=>migrated.restoreState(previous,[],{owner:'agent3'}),{status:409})
  const owner='agent12',firstHelper='blue',replacement='agent17'
  const busy={[firstHelper]:[{status:'agreed',deadline:'19:20',raw:'其他单秘密',orderId:'x'}],
    [replacement]:[{status:'reconfirm',deadline:'晚课后',item:'别人资料'}]}
  const a=order(owner,[owner,firstHelper,replacement],busy)
  const b=order(owner,[owner,firstHelper])
  const calls=requests.length
  await Promise.all([a.act(owner,'parse',{text:raw}),b.act(owner,'parse',{text:raw})])
  await Promise.all([a.act(owner,'publish',food),b.act(owner,'publish',terms)])
  assert.notEqual(a.id,b.id)
  assert.equal(a.view().task.item,food.item)
  assert.equal(b.view().task.item,terms.item)
  const modelInputs=requests.slice(calls).filter(r=>r.profile)
  assert.equal(modelInputs.length,3)
  for(const req of modelInputs){
    const expected=req.terms.item===food.item?busy[req.profile.id].map(({status,deadline})=>({deadline,status})):[]
    assert.deepEqual(req.busy,expected)
    assert(!JSON.stringify(req).includes('其他单秘密'))
  }
  assert(!JSON.stringify(a.view()).includes('19:20'))
  const beforeB=b.instance.exportState()
  await a.act(firstHelper,'offer',{id:firstHelper,fee:8})
  await a.act(owner,'accept',{id:firstHelper})
  assert.equal(a.view(replacement).task.status,'closed')
  await a.act(owner,'revise',{...food,place:'田径场东侧'})
  assert.equal(a.view(replacement).task.place,food.place)
  await a.act(firstHelper,'rejectRevision',{role:'helper'})
  assert.equal(a.view(firstHelper).task.status,'closed')
  assert.equal(a.view(replacement).task.place,'田径场东侧')
  await assert.rejects(a.act(firstHelper,'offer',{id:firstHelper,fee:9}),{status:409})
  await a.act(replacement,'offer',{id:replacement,fee:12})
  await a.act(owner,'accept',{id:replacement})
  assert.equal(a.view().task.helper,replacement)
  assert.deepEqual(b.instance.exportState(),beforeB)
  console.log('通过：同人两单独立、仅传自己的其他任务时限与状态、拒绝改约后换人、V4 原单无损迁移')
  // 地图全组合。河流带内的路线只能经过竖向桥梁和中央两条白色斜桥。
  const {campusWalk,landmarks}=campus
  const pp=state.people, matches=(point,place)=>point[0]===place.x&&point[1]===place.y
  const route=(p,start,end)=>campusWalk(pp,p,start,end)
  let bridges=0
  for(const p of pp)for(const start of landmarks)for(const end of landmarks){
    const {distance,duration,distanceSource,path}=route(p,start,end)
    assert.equal(distanceSource,'campus')
    assert(matches(path[0],p) && path.some(pt=>matches(pt,start)) && matches(path.at(-1),end))
    let meters=0
    for(let i=1;i<path.length;i++){
      const [x,y]=path[i-1],[u,v]=path[i]
      const leg=Math.hypot(x-u,y-v)*10
      assert(leg>0)
      meters+=leg
      // y=321 跨越地图中河床，投影点须落在白色步道的桥面上。
      const t=(321/6-y)/(v-y)
      if(!(t>0&&t<1))continue
      const at=(x+(u-x)*t)*8
      const allowed=[59,225,398,565,731,...[303,505].map(z=>398+(z-398)*(321-270)/(371-270))]
      assert(allowed.some(center=>Math.abs(at-center)<4.5),'路线必须从桥面过河')
      bridges++
    }
    assert(Math.abs(meters-distance)<=0.500001)
    assert(Math.abs(meters/1.25-duration)<=0.500001)
    if(start===end)assert.equal(path.filter(q=>matches(q,start)).length,1)
  }
  assert(bridges>0)
  const [one,two]=landmarks,dorm=landmarks[7]
  const firstRun=route(pp[2],two,dorm)
  assert(firstRun.path.length>3)
  assert(route(pp[3],one,dorm).distance<route(pp[2],one,dorm).distance)
  assert(firstRun.distance<route(pp[3],two,dorm).distance)
  assert.deepEqual(route(pp[2],null,two),{distance:null,duration:null,path:null,distanceSource:null})
  assert.deepEqual(route({...pp[2],x:two.x,y:two.y},two,two),
    {distance:0,duration:0,path:[[two.x,two.y]],distanceSource:'campus'})
  assert.equal(state.task.match.rows.find(r=>r.id==='agent2').distance,firstRun.distance)
  assert.equal(b.view().task.match.rows.find(r=>r.id==='blue').distance,null)
  console.log('通过：4056 条虚拟道路规划，路程与时长回算、地点排序、拐弯过桥、重复坐标和未知留空')
}finally{globalThis.fetch=realFetch}
