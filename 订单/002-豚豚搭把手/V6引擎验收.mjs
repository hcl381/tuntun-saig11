// 从实际构建的 Worker 加载引擎。仅替换模型网关响应，不访问网络，不读取凭据。
import assert from 'node:assert/strict'
import bundle from '../../成果/002-豚豚搭把手/三人版/build-worker.cjs'
import campus from '../../成果/002-豚豚搭把手/三人版/parse.cjs'
const source=bundle('<html>V6</html>')+'\nexport {createEngine}'
const {createEngine}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
const env={SAIG_API_KEY:'local-unit-test'}
const at=s=>Date.parse(s.replace(' ','T')+':00+08:00')
const initial=at('2027-04-12 23:50')
const hour=3600000
const owner='agent11',helper='agent2',other='agent3'
const terms={item:'从二食堂带热豆浆',place:'三栋楼下',deadline:'两小时内',fee:7}
const advice={recommendation:'clarify',text:'请确认豆浆需要加糖吗？',fee:9}
const online=[owner,helper,other]
const calls=[]
let answer=data=>data.profile?advice:terms
const original=globalThis.fetch
globalThis.fetch=async(url,req)=>{
  assert.equal(url,'https://llm.markyin.com/v1/chat/completions')
  const body=JSON.parse(req.body)
  assert.equal(body.model,'qwen4-max')
  const data=JSON.parse(body.messages[1].content)
  calls.push(data)
  const content=JSON.stringify(await answer(data))
  return Response.json({id:crypto.randomUUID(),model:body.model,choices:[{finish_reason:'stop',message:{content}}]})
}
function trial(people=online,config={},settings=env){
  const engine=createEngine(settings)
  const id=crypto.randomUUID()
  const context={owner,id,now:initial,...config}
  const reload=changes=>engine.restoreState(engine.exportState(),people,Object.assign(context,changes))
  reload()
  const view=(me=owner)=>engine.snapshot(me)
  const task=me=>view(me).task
  const act=async(me,type,args={})=>{
    await engine.act({orderId:id,version:view().version,type,...args},me)
    await engine.flush()
    return task(me)
  }
  const denied=async(me,type,args={},status=409)=>{
    const before=engine.exportState()
    await assert.rejects(act(me,type,args),{status})
    assert.deepEqual(engine.exportState(),before)
  }
  const start=async()=>{
    await act(owner,'parse',{text:'麻烦从二食堂带热豆浆到三栋楼下，两小时内给七个点。'})
    return act(owner,'publish',terms)
  }
  return {engine,reload,task,view,act,denied,start}
}
try{
  const window=text=>campus.timeWindow(text,initial)
  for(const [label,ms] of [['两小时内',120],['一个半小时内',90],['半小时内',30],['一刻钟内',15],['2小时十五分钟内',135]]){
    const result=window(label)
    assert.equal(result.deadlineAt,initial+ms*60000,label)
    assert.equal(result.earliestAt,null)
  }
  assert.equal(window('两小时前').deadlineAt,initial-2*hour)
  assert.equal(window('两小时后').earliestAt,initial+2*hour)
  assert.equal(window('两小时后').deadlineAt,null)
  for(const label of ['次日早上八点前','明早8点','4月13日08:00前','2027-04-13 08:00前','周二上午八点'])assert.equal(window(label).deadlineAt,at('2027-04-13 08:00'),label)
  assert.equal(window('晚上11点到次日凌晨1点').deadlineAt,at('2027-04-13 01:00'))
  assert.equal(window('今天23:55-00:30').deadlineAt,at('2027-04-13 00:30'))
  for(const bad of ['下课后','后天有空的时候','明天25:70','2月30日12:30',''])assert.equal(window(bad).timeKind,'unclear')
  console.log('通过 北京时间跨天、模糊、日期校验与内外方向')
  const job=trial()
  const {task,view,act,denied,reload}=job
  const partial={...terms,fee:null,place:''}
  answer=()=>partial
  await act(owner,'parse',{text:'想喝二食堂豆浆，两小时内。'})
  assert.equal(task().questions.length,2)
  assert.equal(task(helper),null)
  const edited={...partial,item:'从二食堂带无糖豆浆'}
  const completed={...terms,item:edited.item,deadline:'120分钟内'}
  reload({now:initial+60000})
  answer=()=>completed
  await act(owner,'parse',{text:'三栋楼下，七分',previous:edited})
  assert.deepEqual(calls.at(-1).previous,edited)
  assert.equal(calls.at(-1).now,'2027-04-12 23:51:00')
  assert.equal(calls.at(-1).anchorAt,'2027-04-12 23:50:00')
  assert.equal(task().deadlineAt,initial+2*hour)
  assert.equal(task().questions.length,0)
  await denied(owner,'publish',{...completed,deadline:'今天中午12点'},400)
  await denied(owner,'publish',{...completed,deadline:'下课前'},400)
  answer=()=>advice
  await act(owner,'publish',completed)
  const c=()=>task().candidates.find(c=>c.id===helper)
  const offer={id:helper,...completed,fee:9,reason:'绕路多走一段'}
  await denied(helper,'offer',{id:helper},400)
  await act(helper,'offer',offer)
  await denied(other,'counter',offer,403)
  await act(owner,'counter',{...offer,fee:8,place:'图书馆门口',reason:'我能来图书馆取'})
  assert.equal(c().proposal.by,owner)
  assert.equal(c().status,'pending')
  assert.equal(calls.at(-1).profile.id,helper)
  assert.equal(calls.at(-1).terms.place,'图书馆门口')
  assert(!JSON.stringify(view(other)).includes('我能来图书馆取'))
  await denied(owner,'accept',{id:helper})
  await act(helper,'offer',{...offer,place:'图书馆门口',fee:8})
  await act(owner,'accept',{id:helper})
  assert.equal(task().status,'reconfirm')
  assert.equal(task().deadlineAt,initial+2*hour)
  assert.equal(task().place,'图书馆门口')
  assert.equal(task(other).status,'closed')
  await denied(helper,'pickup')
  await act(owner,'approve',{role:'blue'})
  const rev=task().rev
  await act(helper,'revise',{...completed,deadline:'40分钟后',reason:'刚下课，晚一点行吗'})
  assert.equal(task().proposal.by,helper)
  assert.equal(task().earliestAt,initial+41*60000)
  assert.deepEqual(task().approvals,{helper:false,blue:false})
  assert(!JSON.stringify(view(other)).includes('刚下课'))
  await denied(owner,'approve',{role:'blue',rev})
  await act(helper,'approve',{role:'helper'})
  await act(owner,'approve',{role:'blue'})
  assert.equal(task().status,'agreed')
  assert(task().distance>0&&task().duration>0&&task().pickupId&&task().dropoffId)
  await denied(helper,'deliver')
  const full=task().duration
  await act(helper,'pickup')
  assert(task().duration<full)
  assert.equal(task().status,'picked')
  await denied(owner,'delay',{text:'迟到'},403)
  await act(helper,'delay',{text:'排队较长，可能晚十分钟'})
  assert(task().risks.some(s=>s.includes('延迟')))
  await denied(helper,'deliver',{},400)
  reload({now:initial+hour})
  await act(helper,'deliver')
  await act(owner,'receive')
  await act(helper,'rate',{role:'helper',stars:4})
  await act(owner,'rate',{role:'blue',stars:5})
  assert.equal(task().status,'done')
  assert.deepEqual(task().ratings,{helper:4,blue:5})
  console.log('通过 多轮补充与锚点、独立报价、私有协商、改约重签、取货延迟和双方评价')
  const pref=job.engine.defaultPreferences(helper)
  const privateNote='独有说明不向别人展示'
  const custom={...pref,note:privateNote,maxOrders:2,minFee:8}
  answer=()=>({preferences:{...custom,status:'busy',busyUntil:'2027-04-13 09:30'},summary:'明早九点半前忙碌，请核对。'})
  const result=await job.engine.parsePreferences('明早九点半之前很忙',helper,custom)
  assert.equal(result.preferences.busyUntil,at('2027-04-13 09:30'))
  assert.equal(result.trace.source,'llm')
  assert.throws(()=>job.engine.validatePreferences({...custom,maxDistance:0}))
  assert.throws(()=>job.engine.validatePreferences({...custom,slots:[{days:'daily',start:'16:00',end:'09:00'}]}))
  assert.throws(()=>job.engine.validatePreferences({...custom,exceptions:[{date:'2027-02-30',start:'08:00',end:'09:00',available:true}]}))
  const existing={status:'picked',deadline:'明天凌晨一点前',deadlineAt:initial+1.8*hour,duration:1000,distance:1250,dropoffId:'spot5',raw:'隐藏的他人订单'}
  const busy={[helper]:[existing]}
  const prefJob=trial([owner,helper],{preferences:{[helper]:custom},busy})
  answer=data=>data.profile?{...advice,text:privateNote}:terms
  await prefJob.start()
  assert.equal(calls.at(-1).busy[0].duration,1000)
  assert.equal(calls.at(-1).busy[0].dropoffId,'spot5')
  assert(calls.at(-1).risks.some(s=>s.includes('路线可能冲突')))
  assert(!JSON.stringify(prefJob.view()).includes('workloadSeconds'))
  assert.equal(calls.at(-1).preferences.note,privateNote)
  assert(!JSON.stringify(calls.at(-1)).includes('隐藏的他人订单'))
  assert(!JSON.stringify(prefJob.view()).includes(privateNote))
  assert.equal(prefJob.view().inference[helper].source,'unavailable')
  await prefJob.denied(helper,'offer',{...offer,fee:7})
  for(const update of [{status:'paused'},{status:'busy'},{maxOrders:1},{maxDistance:1},
      {exceptions:[{date:'2027-04-13',start:'00:00',end:'02:00',available:false}]}]){
    prefJob.reload({preferences:{[helper]:{...custom,...update}}})
    await prefJob.denied(helper,'offer',{...offer,deadline:'明天1:30前'})
  }
  prefJob.reload({preferences:{[helper]:{...custom,status:'busy',busyUntil:initial-1}}})
  await prefJob.act(helper,'offer',offer)
  await prefJob.act(owner,'counter',{...offer,fee:6})
  await prefJob.denied(helper,'offer',{...offer,fee:6})
  await prefJob.act(helper,'offer',offer)
  prefJob.reload({preferences:{[helper]:{...custom,minFee:10}}})
  await prefJob.denied(owner,'accept',{id:helper})
  prefJob.reload({preferences:{[helper]:custom}})
  prefJob.reload({busy:{[helper]:[existing,existing]}})
  await prefJob.denied(owner,'accept',{id:helper})
  prefJob.reload({busy:{[helper]:[{...existing,status:'delivered'},existing]}})
  await prefJob.act(owner,'accept',{id:helper})
  prefJob.reload({busy:{[helper]:[existing,existing]}})
  await prefJob.denied(helper,'approve',{role:'helper'})
  console.log('通过 偏好待确认、日程负荷、私密备注拦截、并发接单上限与签约前重验')
  answer=data=>data.profile?advice:terms
  const retry=trial()
  await retry.start()
  await retry.act(helper,'offer',offer)
  await retry.act(owner,'accept',{id:helper})
  await retry.act(owner,'decline',{id:helper})
  assert.equal(retry.task().rematching,true)
  assert.equal(retry.task(helper).status,'closed')
  assert.equal(retry.task(other).candidates[0].status,'pending')
  await retry.act(other,'decline',{id:other})
  assert(retry.task().alternatives.length)
  const tooFar=trial([owner,helper],{preferences:{[helper]:{...custom,maxDistance:1}}})
  await tooFar.start()
  assert(tooFar.task().alternatives.some(x=>x.includes('缩短步行')))
  const late=trial([owner,helper])
  await late.start()
  late.reload({now:initial+3*hour})
  assert(late.task().risks.some(s=>s.includes('截止')))
  await late.denied(helper,'offer',offer,400)
  await late.act(owner,'revise',{...terms,deadline:'45分钟内'})
  assert.equal(late.task().deadlineAt,initial+3.75*hour)
  assert.equal(late.task(helper).candidates[0].status,'pending')
  const offline=trial([owner,helper],{},{})
  await offline.start()
  assert.equal(offline.view().inference.parse.source,'manual')
  assert.equal(offline.view().inference[helper].source,'unavailable')
  assert.deepEqual(offline.view().messages.map(m=>m.type),['REQUEST'])
  console.log('通过 婉拒换人、无人建议、过期改约和无模型免伪造')
}finally{globalThis.fetch=original}
