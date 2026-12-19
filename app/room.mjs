// 校园账号和会话由 D1 处理，每笔订单和自己的版本锁共用一个 R2 对象。
import {campus} from './campus.mjs'
export async function room(request,env,ctx,createEngine) {
  const bucket=env.BUCKET
  const path=new URL(request.url).pathname
  const post=request.method==='POST'
  const prefix='tuntun/v6/'
  const lockMs=60000
  const hex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('')
  const random=(n=32)=>hex(crypto.getRandomValues(new Uint8Array(n)))
  const bytes=s=>new TextEncoder().encode(s)
  const hash=async s=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(s))))
  const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
  const fail=(status,message)=>{throw Object.assign(new Error(message),{status})}
  const conflict=()=>fail(409,'订单正在处理或已更新，请核对最新状态后再操作')
  async function body(){
    const reader=request.body?.getReader()
    if(!reader)fail(400,'请提交 JSON 数据')
    let text='',size=0
    const decoder=new TextDecoder()
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      size+=value.byteLength
      if(size>16384){void reader.cancel();fail(413,'内容过长，请精简')}
      text+=decoder.decode(value,{stream:true})
    }
    let data
    try{data=JSON.parse(text+decoder.decode())}catch{fail(400,'JSON 格式错误')}
    if(!data||Array.isArray(data)||typeof data!=='object')fail(400,'需要 JSON 对象')
    return data
  }
  async function write(key,value,previous,customMetadata){
    const onlyIf=previous?{etagMatches:previous.etag}:{etagDoesNotMatch:'*'}
    const text=JSON.stringify(value)
    for(let i=0;;i++){
      try{return await bucket.put(key,text,{onlyIf,customMetadata})}
      catch(e){
        // R2 对同一对象的突发写入可能限速。只重试条件写，不重放订单或模型。
        if(i>=2 || !(e.status===429||/429|Too Many Requests|rate limited/i.test(e.message)))throw e
        await new Promise(resolve=>setTimeout(resolve,1050+Math.random()*120))
      }
    }
  }
  try{
    if(!bucket||typeof createEngine!=='function')fail(503,'校园服务尚未就绪')
    const command=request.method+' '+path
    const isGuardExt=path.startsWith('/api/guard/')&&typeof room.guardApi==='function'
    const match15=room.matchHooks??null
    if(!isGuardExt&&!['POST /api/login','POST /api/logout','POST /api/action','POST /api/presence','GET /api/status',
        ...(room.credit?['GET /api/credit']:[]),'GET /api/state','POST /api/preferences','POST /api/preferences/parse',...(match15?['POST /api/campus-settings']:[])].includes(command)){
      fail(404,'接口或方法无效')
    }
    const data=post?await body():{}
    const session=await campus({request,env,data,catalog:createEngine(env),reply,fail,hash,random,standInsDefault:match15?.standInsDefault})
    if(session.response)return session.response
    if(isGuardExt)return await room.guardApi({request,path,method:request.method,env,data,session,reply,fail,hash,random})
    const {id,me,status,preferences,privacyMap,now,verify,withHelper}=session
    const auditAdvice = typeof room.auditAdvice==='function' ? (text,actorId)=>room.auditAdvice(text,actorId,privacyMap?.[actorId]) : null
    const {online}=status
    const pulse=path==='/api/presence'
    const orderPrefix=prefix+'orders/'+id+'/'
    const action=path==='/api/action'
    const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
    if(action&&(typeof data.orderId!=='string'||!uuid.test(data.orderId)||typeof data.type!=='string'||
        !Number.isSafeInteger(data.version)||data.version<0))fail(400,'请提供有效的订单编号、操作和版本')
    const occupied=['agreed','reconfirm','picked','delivered']
    const caches=room.caches??=new WeakMap()
    if(!caches.has(bucket))caches.set(bucket,new Map())
    const cache=caches.get(bucket)
    function minimal(t){
      const {helper,deadline,status,deadlineAt,earliestAt,anchorAt,createdAt,timeKind,distance,duration,pickupId,dropoffId}=t
      return {helper,deadline,status,deadlineAt,earliestAt,anchorAt,createdAt,timeKind,distance,duration,pickupId,dropoffId}
    }
    async function readEntry(row){
      // 只缓存解析后的数据，绝不跨请求保留 R2 流。强一致列表的 ETag 变化时重新读取。
      const recent=cache.get(row.key)
      if(recent&&recent.object.etag===row.etag)return recent
      const object=await bucket.get(row.key)
      if(!object)conflict()
      const entry={order:await object.json(),object:{etag:object.etag}}
      if(object.etag&&(object.size??0)<65536){
        cache.set(row.key,entry)
        if(cache.size>96)cache.delete(cache.keys().next().value)
      }
      return entry
    }
    const open=o=>o.lock?.until>Date.now()
    function visible(o){
      const t=o.state?.task
      return [o.owner,...(t?.candidates||[]).map(c=>c.id)]
    }
    // 列表只记录读取索引。实际每次返回前仍须通过引擎的身份过滤。
    async function listOrders(changing){
      const rows=[]
      let cursor
      do{
        const page=await bucket.list({prefix:orderPrefix,include:['customMetadata'],cursor})
        rows.push(...page.objects)
        cursor=page.truncated?page.cursor:undefined
      }while(cursor)
      let revision=0
      const entries=new Map(),offeredBy=new Map(),creditRows=[]
      await Promise.all(rows.map(async row=>{
        const orderId=row.key.slice(orderPrefix.length)
        const meta=row.customMetadata
        // 信用按校园汇总，即使当前身份看不到整单，也只需读取摘要。
        if(room.credit&&meta?.credit&&meta.stage!=='deleted'){
          try{creditRows.push(JSON.parse(decodeURIComponent(meta.credit)))}catch{}
        }
        if(meta?.offered)offeredBy.set(orderId,meta.offered.split(','))
        if(meta?.revision){
          const mine=meta.audience.split(',').includes(me)
          if(mine)revision+=Number(meta.revision)
          const target=changing&&orderId===data.orderId
          if(!target&&(!mine||meta.stage==='deleted')){
            // 仅在后台取帮手工作量，不拉取其他同学的条款或聊天。
            if(meta.work){
              entries.set(orderId,{summary:true,order:{state:{task:JSON.parse(decodeURIComponent(meta.work))}}})
              return
            }
            if(changing&&pulse&&meta.stage==='matching'&&(meta.full!=='1'||meta.due)){
              // 不一次性打开全校未满员的订单。真正可能补邀的按需读取，找到一笔即停止。
              const asked=meta.asked?.split(',')||[]
              const live=(!meta.until||Number(meta.until)>now)
              const join=meta.full!=='1'&&online.some(p=>!asked.includes(p)&&status.availability[p]==='available')
              // 第 15 题：开着模拟同学且该单还能扩圈，或本轮真人已到 5 分钟，也要推进
              const due=meta.due&&Number(meta.due)<=now
              const needs=status.standIns&&meta.needs==='1'
              if(live&&(join||due||needs))entries.set(orderId,{deferred:row})
              return
            }
            if(!occupied.includes(meta.stage))return
          }
        }
        const {order,object}=await readEntry(row)
        if(!meta?.revision&&visible(order).includes(me))revision+=order.revision
        entries.set(orderId,{order,object,hasCredit:!!meta?.credit})
      }))
      return {entries,revision,offeredBy,creditRows}
    }
    // 他在其他单里已报价、还没结的单数（不含本单）
    function offeredFor(offeredBy,except){
      const counts={}
      for(const [orderId,ids] of offeredBy||[]){
        if(orderId===except)continue
        for(const id of ids)if(id)counts[id]=(counts[id]||0)+1
      }
      return counts
    }
    // 一次列表读取对应一个一致快照。写入后重新列出，信用随新索引重算。
    const creditOf=idx=>idx.credit??=room.credit.compute(idx.creditRows,Date.now())
    const dispatchOf=idx=>idx.dispatch??=room.credit.dispatchMap(creditOf(idx))
    const hookContext=(orderId,idx)=>match15?{
      standIns:!!status.standIns,campus:status.campus,offered:offeredFor(idx.offeredBy,orderId),
      ...(room.credit?{credit:dispatchOf(idx)}:{})
    }:{}
    function workload(entries,except){
      const busy={}
      for(const [orderId,{order}] of entries){
        const t=order?.state?.task
        if(orderId===except||!t?.helper||!occupied.includes(t.status))continue
        const tasks=busy[t.helper]??=[]
        const {helper,...work}=minimal(t)
        tasks.push(work)
      }
      for(const [id,tasks] of Object.entries(busy))busy[id]=tasks.sort((a,b)=>
        Number(a.status==='delivered')-Number(b.status==='delivered')||(a.deadlineAt??Infinity)-(b.deadlineAt??Infinity)).slice(0,12)
      return busy
    }
    function checkExpiry(){
      if(Date.now()>=status.expiresAt)fail(401,'登录已失效，请重新登录')
    }
    async function change(orderId,idx){
      const {entries}=idx
      const entry=entries.get(orderId)
      if(!entry&&(data.type!=='parse'||data.version!==0))fail(404,'订单不存在')
      let {order,object}=entry||{order:{owner:me,revision:0,state:null}}
      const {owner,state}=order
      if(order.deleted)conflict()
      if(!pulse){
        if(!visible(order).includes(me))fail(403,'当前身份无权操作这笔订单')
        if(data.type==='reset'&&(owner!==me||state?.task?.status!=='draft'))fail(403,'只能撤销自己尚未发出的草稿')
      }
      if(open(order))conflict()
      // 上线前已签收的旧单没有摘要，补评不追计。未签收的旧单可从下一次状态更新起计入。
      const signedBeforeCredit=!entry?.hasCredit&&['rating','done'].includes(state?.task?.status)
      const orderKey=orderPrefix+orderId
      async function save(changes){
        checkExpiry()
        if(changes.state)await verify()
        // 以原双签约定为准，防止已定局的违约因进入待重签阶段而消失。
        if(room.credit&&changes.state&&data.type==='revise'&&state?.task?.status==='agreed'&&
            state.task.deadlineAt!=null&&Date.now()>=state.task.deadlineAt){
          fail(409,'已到约定截止时间，不能再改约。请按原约定继续取货、送达。')
        }
        const next={...order,...changes,revision:order.revision+1}
        const stage=next.deleted?'deleted':next.state?.task?.status||'creating'
        const metadata={revision:String(next.revision),audience:visible(next).join(','),stage}
        const t=next.state?.task
        if(t?.helper&&occupied.includes(stage))metadata.work=encodeURIComponent(JSON.stringify(minimal(t)))
        if(stage==='matching'){
          if(t.candidates.filter(c=>['pending','offered'].includes(c.status)).length>=(t.rematching?1:3))metadata.full='1'
          if(t.deadlineAt)metadata.until=String(t.deadlineAt)
          metadata.asked=[owner,...t.candidates.filter(c=>!t.rematching||!['closed','filtered'].includes(c.status)).map(c=>c.id)].join(',')
          if(t.rounds){
            // 第 15 题：已报价未结的人、本轮真人超时时刻、是否还能扩圈
            const offered=t.candidates.filter(c=>c.status==='offered').map(c=>c.id)
            if(offered.length)metadata.offered=offered.join(',')
            const round=t.rounds.at(-1)
            if(round&&!round.closedAt&&round.due&&t.candidates.some(c=>c.status==='pending'&&c.live))metadata.due=String(round.due)
            const idle=!t.candidates.some(c=>['pending','offered'].includes(c.status))
            if(idle&&!t.roundsExhausted&&!['hard','late','none'].includes(t.stuck?.kind))metadata.needs='1'
            if(idle&&(t.roundsExhausted||['hard','late'].includes(t.stuck?.kind)))metadata.full='1'
          }
        }
        if(room.credit&&!signedBeforeCredit&&next.state?.task&&!next.deleted){
          const rec=room.credit.fromOrder(orderId,next.state)
          if(rec){
            metadata.credit=encodeURIComponent(JSON.stringify(rec))
            if(bytes(JSON.stringify(metadata)).length>=2048){
              delete metadata.credit
              console.warn('信用摘要超出订单元数据上限，已跳过')
            }
          }
        }
        const result=await write(orderKey,next,object,metadata)
        if(!result)conflict()
        object=result
        order=next
      }
      // 在模型调用前抢占本单版本。一轮并行建议共享同一个 Promise，其他单可同时提交。
      let gate,blocked,claimed=false
      function beforeModel(){
        return gate??=save({lock:{nonce:random(16),until:Date.now()+lockMs}})
          .then(()=>{claimed=true}).catch(error=>{blocked=error;throw error})
      }
      const engine=createEngine(env,beforeModel)
      engine.restoreState(state,online,{id:orderId,owner,busy:workload(entries,orderId),preferences,privacy:room.guardApi?privacyMap:null,auditAdvice,now,...hookContext(orderId,idx)})
      try{
        if(pulse)engine.presence(online,()=>{})
        else await engine.act(data,me,()=>{})
        await engine.flush()
        // 模型失败时引擎会给空卡。版本竞争必须独立报错，不能被当成模型失败提交。
        if(blocked)throw blocked
        const updated=engine.exportState()
        if(pulse&&updated.version===state.version)return false
        if(claimed&&!open(order))conflict()
        await save({state:updated,lock:null,deleted:!updated.task})
        return true
      }catch(error){
        // 仅凭自己持有的 ETag 释放锁，不覆盖超时后其他请求的新结果。
        if(claimed&&Date.now()<status.expiresAt)await save({lock:null}).catch(()=>{})
        throw error
      }
    }
    const invite=pulse&&!data.leave
    let index=await listOrders(action||invite)
    if(path==='/api/credit'){
      checkExpiry()
      return reply(room.credit.view(creditOf(index),me))
    }
    if(action){
      const current=index.entries.get(data.orderId)?.order
      const task=current?.state?.task
      let actor
      if(task&&visible(current).includes(me)){
        if(['accept','counter','offer'].includes(data.type)&&task.candidates.some(c=>c.id===data.id))actor=data.id
        if(['approve','revise'].includes(data.type))actor=task.helper
      }
      if(actor){
        await withHelper(actor,async()=>{
          // 等到拿到帮手租约才读最新工作量，防止两张单分别读到同一个剩余名额。
          const fresh=await listOrders(true)
          await change(data.orderId,fresh)
        })
      }else await change(data.orderId,index)
      index=await listOrders(false)
    }else if(invite){
      // 同一心跳最多补邀一单，下一轮继续。跳过已在模型处理中的单，不重复提交。
      for(const [orderId,entry] of index.entries){
        if(entry.deferred)Object.assign(entry,await readEntry(entry.deferred))
        const {order}=entry
        if(open(order)||order.state?.task?.status!=='matching')continue
        try{
          if(!await change(orderId,index))continue
        }catch(error){
          if(error.status!==409)throw error
        }
        index=await listOrders(false)
        break
      }
    }
    checkExpiry()
    const orders=[]
    for(const [orderId,{order,summary}] of index.entries){
      if(summary||!order?.state?.task||!visible(order).includes(me))continue
      const engine=createEngine(env)
      engine.restoreState(order.state,online,{id:orderId,owner:order.owner,preferences,privacy:room.guardApi?privacyMap:null,auditAdvice,now:Date.now(),busy:workload(index.entries,orderId),...hookContext(orderId,index)})
      const {version,task,messages,inference}=engine.snapshot(me)
      if(!task)continue
      const creditVerdict=room.credit&&(me===order.owner||me===task.helper)
        ?room.credit.verdict(creditOf(index),orderId):null
      orders.push({version,task,messages,inference,pending:open(order),...(creditVerdict?{creditVerdict}:{})})
    }
    orders.sort((a,b)=>a.task.id.localeCompare(b.task.id))
    if(room.credit&&status.matchInfo){
      const scores=dispatchOf(index)
      status.matchInfo=Object.fromEntries(Object.entries(status.matchInfo).map(([id,info])=>{
        const {score,newbie}=scores[id]
        return [id,{...info,credit:score,newbie}]
      }))
    }
    return reply({...status,serverNow:Date.now(),revision:index.revision+status.preferencesVersion,orders})
  }catch(error){
    if([400,401,403,404,405,409,410,413,422,429,502,504].includes(error.status))return reply({error:error.message},error.status)
    return reply({error:'校园服务暂时不可用，请稍后重新核对订单状态'},503)
  }
}
