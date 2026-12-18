// ./sm node 订单/002-豚豚搭把手/房间验收.mjs
// 也可单独导入 MemoryBucket 供本机浏览器测试使用。
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import bundle from '../../成果/002-豚豚搭把手/三人版/build-worker.cjs'

export class MemoryBucket {
  items=new Map()
  async get(key){
    const item=this.items.get(key)
    if(!item)return null
    const {text,...meta}=item
    return {...meta,json:async()=>JSON.parse(text),text:async()=>text}
  }
  async put(key,text,{onlyIf,customMetadata}={}){
    const exists=this.items.get(key)
    if(onlyIf?.etagDoesNotMatch==='*'&&exists)return null
    if(onlyIf?.etagMatches&&onlyIf.etagMatches!==exists?.etag)return null
    const entry={key,etag:crypto.randomUUID(),uploaded:new Date(Date.now()),customMetadata}
    this.items.set(key,{...entry,text})
    return entry
  }
  async delete(key){
    for(const k of [key].flat())this.items.delete(k)
  }
  async list({prefix='',limit=1000,cursor,include=[]}={}){
    const all=[...this.items.values()].filter(r=>r.key.startsWith(prefix)&&(!cursor||r.key>cursor))
    all.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0)
    const objects=all.slice(0,limit).map(({text,customMetadata,...meta})=>
      include.includes('customMetadata')?{...meta,customMetadata}:meta)
    const truncated=all.length>limit
    return {objects,truncated,cursor:truncated?objects.at(-1).key:undefined}
  }
}

// 用实际打包入口、引擎和模型解析代码。只有 R2 与赛方上游是内存替身。
async function run(){
  const source=bundle('<html>测试</html>')
  const worker=(await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))).default
  const store=new MemoryBucket()
  const env={BUCKET:store,SAIG_API_KEY:'fictional-room-test'}
  const origin='https://room.test'
  const modelCalls=[]
  const raw='原来说12点前送到一栋给3积分。改了，琴房的琴凳请在排练结束前交给我，改在星河剧场后台见，谢礼八积分。'
  const preview={item:'从琴房搬琴凳',place:'星河剧场后台',deadline:'排练结束前',fee:8}
  const edited={item:'搬运两把折叠琴凳',place:'月湖剧场西门',deadline:'第二场彩排开始前',fee:14}
  let pause,failModel=false
  globalThis.fetch=async(url,opts)=>{
    const body=JSON.parse(opts.body)
    const req=JSON.parse(body.messages[1].content)
    modelCalls.push(req)
    if(pause&&pause.matches(req)){pause.started.resolve();await pause.release.promise}
    if(failModel)return new Response('',{status:503})
    const answer=req.profile?{
      text:req.profile.id==='agent2'?'两把琴凳可以摞在一起吗？':'能借推车吗？',
      fee:req.profile.id==='agent2'?16:13,recommendation:'clarify'
    }:preview
    return Response.json({id:crypto.randomUUID(),model:body.model,choices:[{message:{content:JSON.stringify(answer)}}]})
  }
  async function api(route,data,token,status=200,extra={}){
    const headers={origin,'content-type':'application/json',...extra}
    if(token)headers.authorization='Bearer '+token
    const response=await worker.fetch(new Request(origin+'/api/'+route,{
      method:data===undefined?'GET':'POST',headers,body:JSON.stringify(data)
    }),env,{})
    const body=await response.json()
    assert.equal(response.status,status,route+' '+(body.error||'意外成功'))
    assert(!JSON.stringify(body).includes(env.SAIG_API_KEY))
    return body
  }
  const credentials=await api('room',{})
  const {room,master,invite}=credentials
  assert.notEqual(master,invite)
  const login=async(site,key=invite,status=200,as)=> (await api('login',{room,key,site,as},null,status)).token
  const pulse=(token,leave=false)=>api('presence',{leave},token)
  const state=token=>api('state',undefined,token)
  const orderId=crypto.randomUUID()
  const view=(r,id=orderId)=>r.orders.find(o=>o.task.id===id)
  const act=(token,type,version,props={},status=200)=>api('action',{orderId,type,version,...props},token,status)
  const parse=(t,id,version=0,status=200,text=raw)=>act(t,'parse',version,{text,orderId:id},status)
  const waitForModel=matches=>{
    pause={started:Promise.withResolvers(),release:Promise.withResolvers(),matches}
    return Promise.race([pause.started.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('未进入模型')),3000).unref())])
  }
  const resume=()=>{pause.release.resolve();pause=null}
  const [b,m,p]=await Promise.all([login('blue',master),login('mint'),login('peach')])
  await login('blue',invite,403)
  await login('mint',invite,400,'blue')
  await login('mint','a'.repeat(64),401)
  await api('state',undefined,m.replace('_agent2_','_blue_'),401)
  await api('action',{type:'reset',version:0},null,401)
  await api('draft',{raw},b,404)
  await api('room',{},null,403,{origin:'https://elsewhere.test'})
  await api('presence',{me:'blue'},m,400)
  await Promise.all([b,m,p].map(t=>pulse(t)))
  const second=await login('mint')
  await pulse(second)
  assert.deepEqual((await pulse(second,true)).online,['agent2','agent3','blue'])
  assert.deepEqual((await api('status')).online,[])
  assert.deepEqual((await api('status',undefined,b)).online,['agent2','agent3','blue'])
  await api('action',{type:'parse',version:0,text:raw},m,400)
  await parse(m,'../invalid',0,400)
  await parse(b,crypto.randomUUID(),3,404)
  assert.equal(modelCalls.length,0)
  console.log('房间主密钥、邀请限制、票据签名、重复登录和单号校验通过')

  const wait=waitForModel(req=>req.raw===raw)
  const first=parse(b,orderId)
  await wait
  assert.deepEqual((await pulse(m)).orders,[])
  await parse(b,orderId,0,409)
  assert.equal(modelCalls.length,1)
  // A 的模型仍在等待，B 与 A 发单者相同，C 的发单者是邀请入口的陈晨。
  const B=crypto.randomUUID(),C=crypto.randomUUID()
  const [,c]=await Promise.all([
    parse(b,B,0,200,'帮我排一首新曲子'),
    act(p,'parse',0,{orderId:C,text:'请帮忙校对讲稿',owner:'blue',me:'blue'})
  ])
  assert.equal(view(c,C).task.owner,'agent3')
  assert.equal(view(c,C).task.raw,'请帮忙校对讲稿')
  assert.equal(view(c,B),undefined)
  assert.equal(view(await state(b),C),undefined)
  await parse(b,C,1,403)
  await act(m,'reset',1,{orderId:C},403)
  resume()
  const firstResult=await first
  const draft=view(firstResult)
  assert.equal(firstResult.orders.length,2)
  assert.equal(draft.version,1)
  assert.equal(draft.messages.length,0)
  assert.equal(modelCalls[0].raw,raw)
  assert.equal(modelCalls[0].requester.id,'blue')
  assert.equal(modelCalls.find(c=>c.raw==='请帮忙校对讲稿').requester.id,'agent3')
  for(const k in preview)assert.equal(draft.task[k],preview[k])
  for(const t of [m,p])assert.equal(view(await state(t)),undefined)
  const rewritten=await parse(b,B,1)
  assert.equal(view(rewritten,B).task.id,B)
  assert.equal(view(rewritten,B).version,2)
  await act(b,'publish',2,edited,409)
  await act(b,'publish',1,{...edited,fee:51},400)
  await act(p,'publish',1,edited,403)
  const dropped=await act(b,'reset',2,{orderId:B})
  assert.equal(view(dropped,B),undefined)
  assert(dropped.revision>rewritten.revision)
  await parse(b,B,0,409)
  await parse(p,B,0,409)
  assert.deepEqual(view(dropped),draft)
  console.log('同人多单与多发起人并发、身份绑定、草稿隔离、跨单伪造版本、撤销墓碑和重放防护通过')

  const start=modelCalls.length
  const send=()=>act(b,'publish',1,edited).catch(e=>{
    if(e.actual===409)return '冲突'
    throw e
  })
  const published=await Promise.all([send(),send()])
  assert.equal(published.filter(v=>v==='冲突').length,1)
  const accepted=view(published.find(v=>v!=='冲突'))
  assert.equal(accepted.version,2)
  assert.deepEqual(modelCalls.slice(start).map(c=>c.profile.id).sort(),['agent2','agent3'])
  for(const call of modelCalls.slice(start))assert.deepEqual(call.terms,edited)
  assert.equal(accepted.messages.filter(m=>m.type==='PROPOSE').length,0)
  const consultations=accepted.messages.filter(m=>m.type==='CONSULT'&&m.trace?.source==='llm')
  assert.equal(consultations.length,2)
  assert.equal(new Set(consultations.map(c=>c.trace.requestId)).size,2)
  for(const t of [m,p]){
    const snapshot=await pulse(t)
    const current=view(snapshot)
    assert.equal(current.task.raw,'')
    assert.equal(current.task.fee,14)
    assert(current.messages.every(msg=>[msg.from,msg.to].includes(snapshot.me)&&msg.taskId===orderId))
    assert(!JSON.stringify(current).includes('星河剧场'))
  }
  await Promise.all([pulse(b),pulse(m),pulse(p),state(b),state(p)])
  assert.equal(modelCalls.length,start+2)
  assert.equal(view(await state(b)).version,2)
  const refreshed=await login('blue',master)
  assert.equal(view(await state(refreshed)).task.id,accepted.task.id)
  const unrelated=await api('room',{})
  const other=(await api('login',{room:unrelated.room,key:unrelated.master,site:'blue'})).token
  assert.equal((await state(other)).orders.length,0)
  await api('state',undefined,m.replace(room,unrelated.room),401)
  console.log('编辑后分别询价、并发首发、刷新恢复和跨房隔离通过')

  await act(b,'reset',2,{},403)
  await act(m,'offer',2,{id:'agent3',fee:9},403)
  await act(m,'offer',2,{id:'agent2',fee:17})
  assert(!view(await state(p)).messages.some(m=>m.type==='PROPOSE'))
  await act(b,'accept',2,{id:'agent2'},409)
  await act(b,'accept',3,{id:'agent2'})
  await act(b,'reset',4,{},403)
  const beforeC=modelCalls.length
  const another=await act(p,'publish',1,{orderId:C,...edited,place:'二栋楼下'})
  const busy=modelCalls.slice(beforeC)
  assert.deepEqual(busy.map(c=>c.profile.id).sort(),['agent2','blue'])
  assert.deepEqual(busy.find(c=>c.profile.id==='agent2').busy,[{deadline:edited.deadline,status:'agreed'}])
  assert.deepEqual(busy.find(c=>c.profile.id==='blue').busy,[])
  assert(!JSON.stringify(view(another,C)).includes(orderId))
  await act(b,'offer',2,{orderId:C,id:'blue',fee:7})
  await act(p,'accept',3,{orderId:C,id:'blue'})
  assert.equal(view(await state(b),C).task.helper,'blue')
  assert.equal(view(await state(m),C).task.status,'closed')
  await act(b,'revise',4,{...edited,place:'四栋门厅',fee:17})
  assert.equal(modelCalls.at(-1).terms.place,'四栋门厅')
  assert.deepEqual(modelCalls.at(-1).busy,[])
  await act(m,'deliver',5,{role:'helper'},409)
  await act(b,'approve',5,{role:'blue'})
  await act(m,'approve',6,{role:'helper'})
  await act(m,'deliver',7,{role:'helper'})
  await act(b,'receive',8,{role:'blue'})
  await act(b,'rate',9,{role:'blue',stars:5})
  assert.equal(view(await act(m,'rate',10,{role:'helper',stars:4})).task.status,'done')
  await act(b,'reset',11,{},403)
  assert.equal(view(await state(b),C).version,4)
  assert.equal(view(await state(b),C).task.status,'agreed')
  console.log('帮手发单、小满接单、互不覆盖、本人最小时段上下文、改约重签、签收与互评通过')

  const D=crypto.randomUUID()
  failModel=true
  const blank=view(await parse(m,D),D)
  assert.equal(blank.inference.parse.source,'manual')
  assert.equal(blank.task.fee,null)
  assert.equal(blank.task.item+blank.task.place+blank.task.deadline,'')
  failModel=false
  const orderKey='tuntun/v1/orders/'+room+'/'+D
  const saved=await (await store.get(orderKey)).json()
  await store.put(orderKey,JSON.stringify({...saved,lock:{until:Date.now()-1}}))
  assert.equal(view(await parse(m,D,1),D).task.fee,8)
  for(const r of store.items.values())if(r.key.includes('/live/'))r.uploaded=new Date(0)
  assert.deepEqual((await state(b)).online,[])
  assert.deepEqual((await pulse(m)).online,['agent2'])
  await pulse(b)
  // D 发给小满的询问仍未完成，陈晨此时登录。E 必须可独立完成，下一轮心跳只补邀陈晨一次。
  const awaiting=waitForModel(req=>req.profile?.id==='blue')
  const posting=act(m,'publish',2,{...edited,orderId:D})
  await awaiting
  assert.equal(view(await pulse(m),D).pending,true)
  assert.equal(view(await pulse(p),D),undefined)
  const E=crypto.randomUUID()
  await parse(p,E)
  resume()
  await posting
  const before=modelCalls.length
  await Promise.all([pulse(p),pulse(p),pulse(b)])
  await Promise.all([pulse(b),pulse(m),pulse(p)])
  assert.equal(modelCalls.length,before+1,'并发上线重复触发补邀')
  assert.equal(modelCalls.at(-1).profile.id,'agent3')
  assert.equal(view(await state(p),D).messages.filter(m=>m.type==='REQUEST').length,1)
  console.log('模型失败无规则兜底、旧锁过期、补邀期间并发发单、晚到者并发补邀及心跳去重通过')

  const oldKey='tuntun/v1/room/'+unrelated.room
  const old=await (await store.get(oldKey)).json()
  const legacy=await (await store.get('tuntun/v1/orders/'+room+'/'+orderId)).json()
  delete legacy.state.task.owner
  await store.put(oldKey,JSON.stringify({...old,state:legacy.state}))
  const existing=view(await state(other))
  assert.equal(existing.task.owner,'blue')
  assert.equal(existing.task.status,'done')
  assert.equal(existing.version,11)
  assert.deepEqual(existing.messages,legacy.state.messages)
  const fresh=crypto.randomUUID()
  const two=await parse(other,fresh)
  assert.equal(two.orders.length,2)
  assert.deepEqual(view(two),existing)
  const legacyDraft=await (await store.get('tuntun/v1/orders/'+room+'/'+E)).json()
  delete legacyDraft.state.task.owner
  await store.put(oldKey,JSON.stringify({...old,state:legacyDraft.state}))
  await act(other,'reset',1,{orderId:E})
  assert.equal(view(await state(other),E),undefined)
  await parse(other,E,0,409)
  assert.equal(view(await state(other),fresh).task.id,fresh)
  const slow=waitForModel(req=>req.raw==='琴房借用旧型号音箱')
  const delayed=parse(other,fresh,1,409,'琴房借用旧型号音箱')
  await slow
  const delayedKey='tuntun/v1/orders/'+unrelated.room+'/'+fresh
  const held=await (await store.get(delayedKey)).json()
  held.lock.until=Date.now()-1
  await store.put(delayedKey,JSON.stringify(held))
  const newer=await parse(other,fresh,1,200,'改成借用乐谱夹')
  resume()
  await delayed
  assert.deepEqual(view(await state(other),fresh),view(newer,fresh))
  assert.equal(view(newer,fresh).task.raw,'改成借用乐谱夹')
  console.log('过期锁放行新写入，旧模型响应晚到不能覆盖新草稿通过')

  const all=await api('room',{})
  const members=await Promise.all(Array.from({length:24},async(_,n)=>{
    const arg=n?{site:'mint',as:'agent'+n,key:all.invite}:{site:'blue',key:all.master}
    const {token,me}=await api('login',{room:all.room,...arg})
    await pulse(token)
    return {token,me,id:crypto.randomUUID()}
  }))
  assert.equal(new Set(members.map(m=>m.me)).size,24)
  const beforeAll=modelCalls.length
  const results=await Promise.all(members.map(({token,id})=>parse(token,id)))
  assert.equal(modelCalls.length,beforeAll+24)
  assert.equal(new Set(modelCalls.slice(beforeAll).map(c=>c.requester.id)).size,24)
  for(const [i,{token,id,me}] of members.entries()){
    const latest=await state(token)
    assert.equal(latest.online.length,24)
    assert.equal(latest.orders.length,1)
    assert.equal(view(latest,id).task.owner,me)
    assert.equal(latest.revision,results[i].revision)
  }
  console.log('24 个身份同时上线、各自发单与私有草稿隔离通过')
  const key='tuntun/v1/room/'+room
  const record=await (await store.get(key)).json()
  await store.put(key,JSON.stringify({...record,expiresAt:Date.now()-1}))
  await api('state',undefined,b,410)
  await login('blue',master,410)
  console.log('V4 老单保留版本和消息、首次写入迁移后不复活、房间 24 小时到期通过')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const actual=globalThis.fetch
  run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{globalThis.fetch=actual})
}
