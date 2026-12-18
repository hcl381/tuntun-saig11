// Worker 入口已校验同源、HTTP 方法和 Content-Type。房间只保存访问凭据。每一单有独立的 R2 对象和版本锁。
// 身份票据由房间私钥签名。心跳只更新自己的租约，不会改动订单的 ETag。
export async function room(request,env,ctx,createEngine) {
  const bucket=env.BUCKET
  const path=new URL(request.url).pathname
  const post=request.method==='POST'
  const prefix='tuntun/v1/'
  const lifetime=86400000, leaseMs=45000, lockMs=60000
  const hex=bytes=>Array.from(bytes,n=>n.toString(16).padStart(2,'0')).join('')
  const random=(n=32)=>hex(crypto.getRandomValues(new Uint8Array(n)))
  const bytes=s=>new TextEncoder().encode(s)
  const hash=async s=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(s))))
  const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}})
  const fail=(status,message)=>{throw Object.assign(new Error(message),{status})}
  const conflict=()=>fail(409,'订单正在处理或已更新，请核对最新状态后再操作')
  const unauthorized=()=>fail(401,'登录信息无效，请重新进入房间')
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
  async function count(key,add,limit,msg){
    for(let i=0;i<5;i++){
      const prev=await bucket.get(key)
      const value=(prev?await prev.json():0)+add
      if(value>limit)fail(429,msg)
      if(await write(key,value,prev))return
    }
    fail(429,'服务繁忙，请稍后重试')
  }
  try{
    if(!bucket||typeof createEngine!=='function')fail(503,'房间服务尚未就绪')
    const command=request.method+' '+path
    if(!['POST /api/room','POST /api/login','POST /api/action','POST /api/presence','GET /api/status','GET /api/state'].includes(command)){
      fail(404,'接口或方法无效')
    }
    const data=post?await body():{}
    const auth=request.headers.get('authorization')
    if(path==='/api/status'&&!auth){
      const demo=createEngine(env)
      return reply({transport:'poll',model:demo.status(),people:demo.snapshot(null).people,online:[]})
    }
    if(path==='/api/room'){
      const ip=request.headers.get('CF-Connecting-IP')
      const period=Math.floor(Date.now()/600000)
      if(ip)await count(prefix+'create/'+period+'/'+await hash(period+':'+ip),1,24,'创建房间过于频繁，请稍后再试')
      const id=random(16),master=random(),invite=random(),expiresAt=Date.now()+lifetime
      const record={expiresAt,master:await hash(master),invite:await hash(invite),secret:random()}
      if(!await write(prefix+'room/'+id,record))conflict()
      return reply({room:id,master,invite,expiresAt})
    }
    const login=path==='/api/login'
    const ticket=auth?.match(/^Bearer ([a-f0-9]{32})_(blue|agent(?:[1-9]|1[0-9]|2[0-3]))_([a-f0-9]{32})_([a-f0-9]{64})$/)
    if(!login&&!ticket)unauthorized()
    const id=login?data.room:ticket[1]
    if(typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id))unauthorized()
    const key=prefix+'room/'+id
    const previous=await bucket.get(key)
    if(!previous)unauthorized()
    const record=await previous.json()
    if(Date.now()>=record.expiresAt)fail(410,'房间已满 24 小时，请创建新房间')
    const signingKey=await crypto.subtle.importKey('raw',bytes(record.secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
    if(login){
      const sites=new Map([['blue','blue'],['mint','agent2'],['peach','agent3']])
      if(data.as!==undefined&&(data.site!=='mint'||typeof data.as!=='string'||!/^agent(?:[1-9]|1[0-9]|2[0-3])$/.test(data.as)))fail(400,'请选择有效的帮手身份')
      const me=data.as||sites.get(data.site)
      if(!me)fail(400,'请选择有效的入口')
      if(typeof data.key!=='string'||!/^[a-f0-9]{64}$/.test(data.key))unauthorized()
      const digest=await hash(data.key)
      if(digest!==record.master&&digest!==record.invite)unauthorized()
      if(digest!==record.master&&me==='blue')fail(403,'邀请链接不能登录小满')
      const payload=id+'_'+me+'_'+random(16)
      const signature=await crypto.subtle.sign('HMAC',signingKey,bytes(payload))
      return reply({me,token:payload+'_'+hex(new Uint8Array(signature)),expiresAt:record.expiresAt})
    }
    const [, ,me,nonce,sig]=ticket
    const signature=Uint8Array.from(sig.match(/../g),s=>parseInt(s,16))
    if(!await crypto.subtle.verify('HMAC',signingKey,signature,bytes(id+'_'+me+'_'+nonce)))unauthorized()
    const pulse=path==='/api/presence'
    if(pulse&&(Object.keys(data).some(k=>k!=='leave')||('leave' in data&&typeof data.leave!=='boolean')))fail(400,'在线状态参数错误')
    const leasePrefix=prefix+'live/'+id+'/'
    const leaseKey=leasePrefix+me+'_'+nonce
    const {objects,truncated}=await bucket.list({prefix:leasePrefix})
    const active=new Map()
    for(const {key:name,uploaded} of objects){
      const time=+new Date(uploaded)
      if(time+leaseMs>Date.now())active.set(name,time)
    }
    // 只统计有效租约。不能按旧 list 的结果删除刚续期的会话。
    if(pulse){
      if(data.leave){
        await bucket.delete(leaseKey)
        active.delete(leaseKey)
      }else if(!active.has(leaseKey)||active.get(leaseKey)+15000<Date.now()){
        if(!active.has(leaseKey)&&(active.size>=96||truncated))fail(429,'在线窗口过多，请稍后再试')
        await bucket.put(leaseKey,'1')
        active.set(leaseKey,Date.now())
      }
    }
    const online=[...new Set([...active.keys()].map(k=>k.slice(leasePrefix.length).split('_')[0]))].sort()
    const catalog=createEngine(env)
    const {people,landmarks}=catalog.snapshot(null)
    const status={model:catalog.status(),transport:'poll',online,expiresAt:record.expiresAt,people,landmarks}
    if(path==='/api/status')return reply(status)

    const orderPrefix=prefix+'orders/'+id+'/'
    const action=path==='/api/action'
    const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
    if(action&&(typeof data.orderId!=='string'||!uuid.test(data.orderId)||typeof data.type!=='string'||
        !Number.isSafeInteger(data.version)||data.version<0))fail(400,'请提供有效的订单编号、操作和版本')
    const occupied=['agreed','reconfirm','delivered']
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
      const entries=new Map()
      await Promise.all(rows.map(async row=>{
        const orderId=row.key.slice(orderPrefix.length)
        const meta=row.customMetadata
        if(meta?.revision){
          const mine=meta.audience.split(',').includes(me)
          if(mine)revision+=Number(meta.revision)
          const needed=changing&&(orderId===data.orderId||occupied.includes(meta.stage)||pulse&&meta.stage==='matching')
          if(!needed&&(!mine||meta.stage==='deleted'))return
        }
        const object=await bucket.get(row.key)
        if(!object)conflict()
        const order=await object.json()
        if(!meta?.revision&&visible(order).includes(me))revision+=order.revision
        entries.set(orderId,{order,object})
      }))
      // V4 单保留原 ID/版本，第一次变更才落到独立键。墓碑也优先于旧记录。
      const legacy=record.state?.task
      if(legacy&&!rows.some(r=>r.key===orderPrefix+legacy.id)){
        const order={owner:legacy.owner||'blue',state:record.state,revision:record.state.version,lock:record.lock}
        entries.set(legacy.id,{order,object:null})
        if(visible(order).includes(me))revision+=order.revision
      }
      return {entries,revision}
    }
    function workload(entries,except){
      const busy={}
      for(const [orderId,{order}] of entries){
        const t=order.state?.task
        if(orderId===except||!t?.helper||!occupied.includes(t.status))continue
        const tasks=busy[t.helper]??=[]
        if(tasks.length<12)tasks.push({deadline:t.deadline,status:t.status})
      }
      return busy
    }
    function checkExpiry(){
      if(Date.now()>=record.expiresAt)fail(410,'房间已过期')
    }
    async function change(orderId,entries){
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
      const orderKey=orderPrefix+orderId
      async function save(changes){
        checkExpiry()
        const next={...order,...changes,revision:order.revision+1}
        const stage=next.deleted?'deleted':next.state?.task?.status||'creating'
        const metadata={revision:String(next.revision),audience:visible(next).join(','),stage}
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
      engine.restoreState(state,online,{id:orderId,owner,busy:workload(entries,orderId)})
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
        if(claimed&&Date.now()<record.expiresAt)await save({lock:null}).catch(()=>{})
        throw error
      }
    }
    const invite=pulse&&!data.leave
    let index=await listOrders(action||invite)
    if(action){
      await change(data.orderId,index.entries)
      index=await listOrders(false)
    }else if(invite){
      // 同一心跳最多补邀一单，下一轮继续。跳过已在模型处理中的单，不重复提交。
      for(const [orderId,{order}] of index.entries){
        if(open(order)||order.state?.task?.status!=='matching')continue
        try{
          if(!await change(orderId,index.entries))continue
        }catch(error){
          if(error.status!==409)throw error
        }
        index=await listOrders(false)
        break
      }
    }
    checkExpiry()
    const orders=[]
    for(const [orderId,{order}] of index.entries){
      if(!order.state?.task||!visible(order).includes(me))continue
      const engine=createEngine(env)
      engine.restoreState(order.state,online,{id:orderId,owner:order.owner})
      const {version,task,messages,inference}=engine.snapshot(me)
      if(task)orders.push({version,task,messages,inference,pending:open(order)})
    }
    orders.sort((a,b)=>a.task.id.localeCompare(b.task.id))
    return reply({me,...status,revision:index.revision,orders})
  }catch(error){
    if([400,401,403,404,409,410,413,429].includes(error.status))return reply({error:error.message},error.status)
    return reply({error:'房间暂时不可用，请稍后重新核对订单状态'},503)
  }
}
