// ./sm node 订单/002-豚豚搭把手/房间验收.mjs
// 也可单独导入 MemoryBucket 供本机浏览器测试使用。
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'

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

// V6 使用实际的 Worker、SQLite、账号校验与多单状态机。仅替换 R2 与上游模型。
async function run(){
  const {setup}=await import('./V6账号验收.mjs')
  const {api,login,state,pulse,DB,BUCKET,create}=await setup()
  const beforeV5='tuntun/v1/room/old'
  await BUCKET.put(beforeV5,'{"untouched":true}')
  const calls=[]
  let pause,offline=false
  const preview={item:'从二食堂带一份蒸饺',place:'三栋楼下',deadline:'半小时内',fee:8}
  const terms={item:'从二食堂带一份豆沙包',place:'四栋北门',deadline:'45分钟内',fee:14}
  const raw='谁能帮我从二食堂捎一份蒸饺？半小时内三栋楼下见，辛苦费八积分。'
  globalThis.fetch=async(_url,options)=>{
    const data=JSON.parse(JSON.parse(options.body).messages[1].content)
    calls.push(data)
    if(pause?.match(data)){pause.start.resolve();await pause.finish.promise}
    if(offline)return new Response('',{status:503})
    const answer=data.profile?{fee:15,recommendation:'clarify',text:'请问需要带餐具吗？'}:preview
    return Response.json({id:crypto.randomUUID(),model:'qwen4-max',choices:[{message:{content:JSON.stringify(answer)}}]})
  }
  const waitFor=match=>{
    pause={start:Promise.withResolvers(),finish:Promise.withResolvers(),match}
    return Promise.race([pause.start.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('未触发模型调用')),2000).unref())])
  }
  const resume=()=>{pause.finish.resolve();pause=null}
  const view=(result,id)=>result.orders.find(o=>o.task.id===id)
  const load=async(token,id)=>view(await state(token),id)
  const act=(token,id,version,type,extra={},code=200)=>api('action',{orderId:id,version,type,...extra},token,code)
  const parse=(t,id,text=raw,v=0,status=200)=>act(t,id,v,'parse',{text},status)
  const publish=(t,id,v=1)=>act(t,id,v,'publish',terms)
  const offer=(t,id,v=2)=>act(t,id,v,'offer',{...terms,id:'agent2',fee:15})
  const accept=(t,id,v=3)=>act(t,id,v,'accept',{id:'agent2'})
  const set=async(t,changes)=>{
    const {preferences,preferencesVersion}=await state(t)
    return api('preferences',{preferences:{...preferences,...changes},preferencesVersion},t)
  }
  async function refused(promise){
    try{await promise}catch(e){if([400,403,409].includes(e.actual))return e.actual;throw e}
    assert.fail('本次动作应被拒绝')
  }
  const id=()=>crypto.randomUUID()
  try{
    const [b,m,p,separate]=await Promise.all([login('blue'),login('agent2'),login('agent3'),login('agent2','独立测试')])
    await set(m,{slots:[],maxOrders:1,skills:['带饭'],note:'个人偏好石榴红',maxDistance:5000})
    await set(p,{status:'paused'})
    const A=id(),B=id(),C=id()
    await api('action',{type:'parse',version:0,text:raw},m,400)
    await parse(m,'../invalid',raw,0,400)
    await parse(b,id(),raw,3,404)
    const waiting=waitFor(x=>x.raw===raw)
    const first=parse(b,A)
    await waiting
    assert.deepEqual((await pulse(m)).orders,[])
    await parse(b,A,raw,0,409)
    assert.equal(calls.length,1)
    const [,other]=await Promise.all([parse(b,B,'需要一把折叠伞'),act(p,C,0,'parse',{text:'请帮忙校对讲稿',owner:'blue',me:'blue'})])
    assert.equal(view(other,C).task.owner,'agent3')
    assert(!view(other,B))
    assert(!await load(b,C))
    await parse(b,C,raw,1,403)
    await act(m,C,1,'reset',{},403)
    resume()
    const draft=view(await first,A)
    assert.equal(draft.task.owner,'blue')
    assert.equal(draft.messages.length,0)
    assert.equal(calls[0].requester.id,'blue')
    assert.equal(calls.find(c=>c.raw==='请帮忙校对讲稿').requester.id,'agent3')
    for(const k in preview)assert.equal(draft.task[k],preview[k])
    const rewritten=view(await parse(b,B,raw,1),B)
    assert.equal(rewritten.version,2)
    await act(b,A,2,'publish',terms,409)
    await act(b,A,1,'publish',{...terms,fee:51},400)
    await act(p,A,1,'publish',terms,403)
    assert(!view(await act(b,B,2,'reset'),B))
    await parse(b,B,raw,0,409)
    await parse(p,B,raw,0,409)
    assert.equal((await load(b,A)).version,1)
    console.log('多单并发、账号绑定、私有草稿、跨单错版和撤销后重放通过')

    const callStart=calls.length
    const [one,two]=await Promise.allSettled([publish(b,A),publish(b,A)])
    assert.equal([one,two].filter(r=>r.status==='fulfilled').length,1)
    assert.equal([one,two].find(r=>r.status==='rejected').reason.actual,409)
    const published=await load(b,A)
    assert.equal(published.task.status,'matching')
    assert.equal(published.version,2)
    assert.deepEqual(calls.slice(callStart).map(c=>c.profile.id),['agent2'])
    assert.deepEqual(calls.at(-1).terms,terms)
    assert(!JSON.stringify(published).includes('个人偏好石榴红'))
    assert.equal((await load(m,A)).task.raw,'')
    assert(!await load(p,A))
    assert(!await load(separate,A))
    await act(separate,A,2,'offer',{...terms,id:'agent2'},404)
    await act(b,A,2,'reset',{},403)
    await act(m,A,2,'offer',{...terms,id:'agent3'},403)
    await Promise.all([pulse(b),pulse(m),pulse(p),pulse(p)])
    assert.equal(calls.length,callStart+1)
    await set(m,{status:'paused'})
    await refused(offer(m,A))
    await set(m,{status:'available'})
    await offer(m,A)
    assert(!await load(p,A))
    await set(m,{status:'paused'})
    await refused(accept(b,A))
    await set(m,{status:'available'})
    await publish(p,C)
    await offer(m,C)
    console.log('并发首发只问一次、暂停后旧邀请与旧报价重新校验、校园隔离通过')

    const race=await Promise.allSettled([accept(b,A),accept(p,C)])
    assert.equal(race.filter(r=>r.status==='fulfilled').length,1,'同一个帮手的最后一个履约名额被重复占用')
    const [[selected,owner],[loser,otherOwner]]=race[0].status==='fulfilled'?[[A,b],[C,p]]:[[C,p],[A,b]]
    assert.equal((await load(owner,selected)).task.status,'reconfirm')
    await refused(accept(otherOwner,loser))
    const approval=async(t,which,role)=>act(t,which,(await load(t,which)).version,'approve',{role})
    await approval(owner,selected,'blue')
    await set(m,{status:'paused'})
    await refused(approval(m,selected,'helper'))
    await set(m,{status:'available'})
    await approval(m,selected,'helper')
    assert.equal((await load(m,selected)).task.status,'agreed')
    await refused(accept(otherOwner,loser))
    assert.equal((await load(m,loser)).task.status,'matching')
    assert.equal((await DB.prepare('SELECT COUNT(*) AS n FROM tuntun6_signing').first()).n,0)
    console.log('同一帮手跨单并发签约、偏好更新后双签、占用上限与锁释放通过')

    const step=async(t,type,props={})=>act(t,selected,(await load(t,selected)).version,type,props)
    await step(m,'pickup')
    await step(m,'delay',{text:'出门要排队，可能晚几分钟。'})
    await refused(accept(otherOwner,loser))
    await step(m,'deliver')
    await step(owner,'receive')
    await step(owner,'rate',{role:'blue',stars:5})
    await step(m,'rate',{role:'helper',stars:4})
    assert.equal((await load(owner,selected)).task.status,'done')
    await accept(otherOwner,loser)
    assert.equal((await load(m,loser)).task.status,'reconfirm')
    console.log('取货、延误、履约互评、名额释放与其他订单不受影响通过')

    const D=id()
    const disposable=await login('agent4')
    const wait=waitFor(x=>x.raw==='请借用谱架')
    const pending=parse(disposable,D,'请借用谱架',0,401)
    await wait
    await api('logout',{},disposable)
    resume()
    await pending
    assert(!await load(await login('agent4'),D))
    offline=true
    const failedId=id()
    const failed=view(await parse(b,failedId,'请借用谱架'),failedId)
    assert.equal(failed.inference.parse.source,'manual')
    assert.equal(failed.task.item+failed.task.place+failed.task.deadline,'')
    assert.equal(failed.task.fee,null)
    offline=false
    console.log('模型等待中注销阻止提交，模型故障无规则兜底通过')

    const lateB=await login('blue','晚到校园')
    const lateId=id()
    await parse(lateB,lateId)
    await publish(lateB,lateId)
    const before=calls.length
    const lateM=await login('agent2','晚到校园')
    await Promise.all([pulse(lateM),pulse(lateB),pulse(lateM)])
    assert.equal(calls.length,before+1)
    assert.equal((await load(lateM,lateId)).messages.filter(m=>m.type==='REQUEST').length,1)
    await offer(lateM,lateId,3)
    await act(lateB,lateId,4,'counter',{...terms,id:'agent2',fee:12,reason:'能把交接地点改在北门吗？'})
    await offer(lateM,lateId,5)
    await accept(lateB,lateId,6)
    const unrelated=await login('agent5','晚到校园')
    assert(!await load(unrelated,lateId))
    console.log('多端并发补邀仅一次，双方议价再选定，其他人不可见通过')

    const [host,helper]=await Promise.all([login('agent8','时段校园'),login('agent2','时段校园')])
    const calendarId=id()
    const timeTerms={...terms,deadline:'明天15:00前'}
    const tomorrow=new Date(Date.now()+86400000+28800000).toISOString().slice(0,10)
    const exceptions=[{date:tomorrow,start:'14:00',end:'17:00',available:false}]
    await parse(host,calendarId)
    await act(host,calendarId,1,'publish',timeTerms)
    const tryOffer=(version,fee)=>act(helper,calendarId,version,'offer',{id:'agent2',...timeTerms,fee})
    await set(helper,{exceptions})
    await refused(tryOffer(2,15))
    await set(helper,{exceptions:[],minFee:16})
    await refused(tryOffer(2,15))
    await tryOffer(2,16)
    await act(host,calendarId,3,'counter',{id:'agent2',...timeTerms,fee:13})
    await refused(tryOffer(4,13))
    await tryOffer(4,16)
    await set(helper,{minFee:18})
    await refused(accept(host,calendarId,5))
    await set(helper,{minFee:16})
    await accept(host,calendarId,5)
    await approval(host,calendarId,'blue')
    await set(helper,{exceptions})
    await refused(approval(helper,calendarId,'helper'))
    await set(helper,{exceptions:[],minFee:17})
    await refused(approval(helper,calendarId,'helper'))
    await set(helper,{minFee:16})
    await approval(helper,calendarId,'helper')
    const final=await load(host,calendarId)
    assert.equal(final.task.status,'agreed')
    assert.equal(final.task.fee,16)
    assert(!JSON.stringify(final).includes('14:00'))
    console.log('例外时段与最低积分在报价、还价、选定、最终双签时重新校验通过')

    const members=await Promise.all(Array.from({length:24},async(_,i)=>{
      const me=i?'agent'+i:'blue'
      return {token:await login(me,'并行校园'),me,id:id()}
    }))
    const results=await Promise.all(members.map(({token,id})=>parse(token,id)))
    for(const [i,member] of members.entries()){
      const r=await state(member.token)
      assert.equal(r.online.length,24)
      assert.equal(r.orders.length,1)
      assert.equal(view(r,member.id).task.owner,member.me)
      assert.equal(r.revision,results[i].revision)
    }
    assert.deepEqual(await (await BUCKET.get(beforeV5)).json(),{untouched:true})
    console.log('24 个身份同时发单、私有订单与 V5 历史数据不受影响通过')
    const prefix=[...BUCKET.items.keys()].find(k=>k.endsWith('/'+members[0].id)).slice(0,-36)
    for(let n=0;n<1200;n++){
      await BUCKET.put(prefix+id(),'{}',{customMetadata:{revision:'2',stage:'done',audience:'agent1,agent6'}})
    }
    const read=BUCKET.get.bind(BUCKET),list=BUCKET.list.bind(BUCKET)
    let lists=0,reads=0
    BUCKET.get=k=>{reads++;return read(k)}
    BUCKET.list=options=>{lists++;return list(options)}
    const worker=await create()
    assert.equal((await api('state',undefined,members[0].token,200,worker)).orders.length,1)
    assert.deepEqual([lists,reads],[2,1])
    assert.equal((await api('presence',{},members[0].token,200,worker)).orders.length,1)
    assert.deepEqual([lists,reads],[4,1])
    console.log('1224 单分两页列出，冷读仅取本人一份正文，下一次心跳未重读正文')
  }finally{DB.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const actual=globalThis.fetch
  globalThis.fetch=async()=>{throw Error('禁止外发')}
  run().catch(e=>{console.error(e.name,e.message.slice(0,200),e.stack?.split('\n').find(l=>l.includes('房间验收.mjs')));process.exitCode=1})
    .finally(()=>{globalThis.fetch=actual})
}
