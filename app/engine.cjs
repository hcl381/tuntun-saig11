'use strict'
const {minutes,locate,category,landmarks,campusWalk,timeWindow,beijing,localDay} = require('./parse.cjs')
const llm = require('./llm.cjs')
const { randomUUID } = require('node:crypto')
const colors = ['#3F7CF4','#F6A553','#57B998','#E78499','#8E80DF','#44ACCB','#CE8760','#6D9C53']
const names = '小蓝 阿栗 小薄荷 桃桃 芋圆 小溪 饼干 豆豆 小禾 南瓜 青团 小莓 星星 泡泡 可可 小竹 海盐 小橙 小葱 蜜桃 薯泥 晴空 焦糖 抹茶'.split(' ')
const owners = '小满 阿宁 小乔 陈晨 林夕 阿泽 小夏 嘉嘉 墨墨 大白 阿远 小七 安安 南星 小鱼 小林 小叶 晓晓 一一 木木 言言 阿川 糖糖 阿辰'.split(' ')
const places = ['三栋','五栋','图书馆','一栋','二栋','四栋','六栋','七栋']
const policies = [
  '只接受归还图书，其他委托自动婉拒',
  '顺路时建议加 1 积分，须主人确认',
  '可以按原价帮忙，须主人确认'
]
const locations = [[65,69],[46,35],[81,17],[16,17],[34,9],[49,13],[63,8],[9,32],[35,28],[63,30],[90,32],[26,43],[72,45],[38,48],[58,47],[8,63],[28,63],[48,62],[77,61],[91,67],[8,83],[29,85],[50,84],[70,85]]
const agents = new Map()
const competition = () => llm.status().provider==='saig'
const jobs = new Set()
const inbox = new Set()
function dispatch(t,onChange) {
  const ids=[...inbox]
  inbox.clear()
  onChange()
  for (const id of ids) schedule(t,id,onChange)
}
function schedule(t,id,onChange) {
  const job = improve(t,id,onChange)
  jobs.add(job)
  job.finally(()=>jobs.delete(job))
}
async function flush() {
  while (jobs.size) await Promise.all([...jobs])
}
function exportState() {
  const {version,task,messages,inference} = state
  return structuredClone({version,task,messages,inference})
}
// 一个实例只处理一个服务端绑定的订单。未绑定的旧本机入口仍使用默认发起人。
let binding={owner:'blue',id:null}
let schedules=new Map(),preferences={},fixedNow,privacyMap=null,auditAdvice=null
// 第 15 题钩子：install 注入排序、默认偏好与模拟同学规则；未注入时与第 11 题完全一致。
let hooks=null,standIns=false,campusCode='',offeredCounts={},creditMap=null
const now=()=>fixedNow??Date.now()
const skillNames=['带饭','快递','打印','还书','其他']
function defaultPreferences(me){
  const p=agents.get(me)?.profile
  check(p,'请选择有效身份')
  const unified=hooks?.prefsDefaults(me)
  if(unified)return unified
  const [start,end]=p.free.split('–')
  return {status:'available',busyUntil:null,slots:[{days:'daily',start,end}],exceptions:[],
    skills:[...p.skills],maxDistance:2000,minFee:1,maxOrders:3,note:''}
}
function validatePreferences(pref){
  check(pref && typeof pref==='object' && !Array.isArray(pref),'请填写完整的接单偏好')
  const {status,busyUntil,slots,exceptions,skills,maxDistance,minFee,maxOrders,note}=pref
  const integer=(n,max)=>Number.isInteger(n)&&n>=1&&n<=max
  const day=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)
  const clock=t=>typeof t==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)
  const hours=x=>x&&clock(x.start)&&clock(x.end)&&x.start<x.end
  check(['available','busy','paused'].includes(status)&&(busyUntil===null||integer(busyUntil,4102444800000)),'请检查接单状态和忙碌结束时间')
  check(Array.isArray(slots)&&slots.length<=12&&slots.every(x=>hours(x)&&['weekday','weekend','daily'].includes(x.days)),'常用时段最多 12 项，请按当天开始、结束时间填写')
  check(Array.isArray(exceptions)&&exceptions.length<=24&&exceptions.every(x=>hours(x)&&day(x.date)&&typeof x.available==='boolean'),'请检查例外日期和时段，最多 24 项')
  check(Array.isArray(skills)&&skills.length<=5&&skills.every(s=>skillNames.includes(s)),'请选择有效的任务类别')
  check(integer(maxDistance,5000)&&integer(minFee,50)&&integer(maxOrders,12),'请检查步行上限、最低积分和最大接单数')
  check(typeof note==='string'&&!/密码|密钥|验证码|口令|https?:|www\./i.test(note),'偏好中不能填写隐私信息')
  return {status,busyUntil:status==='busy'?busyUntil:null,
    slots:slots.map(({days,start,end})=>({days,start,end})),
    exceptions:exceptions.map(({date,start,end,available})=>({date,start,end,available})),
    skills:[...new Set(skills)],maxDistance,minFee,maxOrders,note:note.trim()?clean(note,120,'偏好备注'):''}
}
async function parsePreferences(raw,me,previous){
  const result=await llm.parsePreferences(clean(raw,600,'偏好描述'),me,validatePreferences(previous??defaultPreferences(me)),now())
  return {preferences:validatePreferences(result.preferences),summary:clean(result.summary,120,'偏好摘要'),trace:traceOf(result)}
}
function prefs(me){return preferences[me]??defaultPreferences(me)}

function restoreState(saved,online=[],context={}) {
  const t=saved?.task
  const owner=t ? t.owner??'blue' : context.owner??'blue'
  const id=t?.id??context.id??null
  check(agents.has(owner) && (!t || (t.helper!==owner && !t.candidates.some(c=>c.id===owner))),
    '订单身份信息不一致',409)
  check((context.owner===undefined || context.owner===owner) && (context.id===undefined || context.id===id),
    '订单与房间记录不一致',409)
  if (context.id!==undefined) check(typeof id==='string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(id),'请提供有效订单编号')
  configRevision++
  inbox.clear()
  connected = new Set(online)
  binding={owner,id}
  preferences=context.preferences??{}
  privacyMap=context.privacy??null
  auditAdvice=typeof context.auditAdvice==='function'?context.auditAdvice:null
  fixedNow=Number.isFinite(context.now)?context.now:undefined
  standIns=!!hooks&&context.standIns===true
  campusCode=typeof context.campus==='string'?context.campus.slice(0,64):''
  creditMap=hooks&&context.credit&&typeof context.credit==='object'?context.credit:null
  offeredCounts={}
  for(const [person,n] of Object.entries(hooks&&context.offered||{}))
    if(agents.has(person)&&Number.isInteger(n)&&n>0)offeredCounts[person]=Math.min(n,12)
  // 不保留其他订单的 ID、原文、对象和金额，只传本人的履约时限。
  schedules=new Map()
  for(const [person,items] of Object.entries(context.busy||{})){
    if(!agents.has(person)||!Array.isArray(items))continue
    const records=items.filter(row=>row && typeof row.deadline==='string' && row.deadline.length<=40 &&
      ['agreed','reconfirm','picked','delivered'].includes(row.status)).slice(0,12)
    schedules.set(person,records.map(row=>{
      const details={deadline:row.deadline,status:row.status}
      if(['within','after','by','range'].includes(row.timeKind))details.timeKind=row.timeKind
      for(const k of ['deadlineAt','earliestAt','anchorAt','createdAt','distance','duration'])
        if(Number.isFinite(row[k])) details[k]=row[k]
      for(const k of ['pickupId','dropoffId'])if(landmarks.some(p=>p.id===row[k]))details[k]=row[k]
      return details
    }))
  }
  Object.assign(state, saved ? structuredClone(saved) : {version:0,task:null,messages:[],inference:blank()})
  if(state.task)state.task.owner=owner
}
const capacity = t => t.rematching ? 1 : 3
// 关闭的询问只在新一轮改约被拒后可重开。明确婉拒过的人不再打扰。
const reusable = (t,c) => t.rematching && (c.status==='closed' || c.status==='filtered')
const active = c => c.status==='pending' || c.status==='offered'
let connected = new Set()
// 所有相对描述都在首次写入或明确改时刻时固化；读取与只改价格不刷新时限。
const DAY=86400000
const timeKeys=['anchorAt','timeKind','earliestAt','deadlineAt']
const takeTime=t=>Object.fromEntries(timeKeys.map(k=>[k,t[k]??null]))
function anchored(deadline,base){
  if(base?.anchorAt!=null){
    if(base.deadline===deadline)return takeTime(base)
    // 模型在补充其他字段时可能把“两小时内”规范成“120 分钟内”。
    const interpreted=timeWindow(deadline,base.anchorAt)
    if(interpreted.timeKind!=='unclear'&&timeKeys.every(k=>interpreted[k]===base[k]))return interpreted
  }
  return timeWindow(deadline,now())
}
function validTime(terms){
  if(!competition())return
  check(terms.timeKind!=='unclear','请明确日期与时间，例如明天 12:30 前或 40 分钟内')
  check(terms.deadlineAt==null||terms.deadlineAt>now(),'约定的截止时间已过，请修改时间')
}
function proposal(input,base,by,rev){
  const card=terms(input)
  const result={...card,...anchored(card.deadline,base),by,rev,reason:input.reason?.trim?.()?clean(input.reason,100,'协商说明'):''}
  validTime(result)
  return result
}
function dayAvailable(pref,start,end){
  if(!pref.slots.length&&!pref.exceptions.length)return true
  const time=t=>Number(t.slice(0,2))*3600000+Number(t.slice(3))*60000
  for(let day=localDay(start),n=0;day<=end&&n<31;day+=DAY,n++){
    const weekday=new Date(day+28800000).getUTCDay()
    const kind=weekday===0||weekday===6?'weekend':'weekday'
    const date=beijing(day).slice(0,10)
    const exceptions=pref.exceptions.filter(e=>e.date===date)
    const slots=pref.slots.filter(s=>s.days==='daily'||s.days===kind)
    const at=Math.max(start,day)
    const probes=[at,...[...slots,...exceptions].flatMap(s=>[day+time(s.start),day+time(s.end)])]
    for(const ms of probes){
      if(ms<at||ms>end)continue
      const has=s=>ms>=day+time(s.start)&&ms<day+time(s.end)
      if(exceptions.findLast(has)?.available??(!pref.slots.length||slots.some(has)))return true
    }
  }
  return false
}
function flags(t){
  const at=now()
  const questions=[],risks=[]
  if(!t.item)questions.push('需要帮忙做什么？')
  if(!t.place)questions.push('在哪里交接或办理？')
  if(!t.fee)questions.push('给帮手多少积分？')
  if(!t.deadline||t.timeKind==='unclear')questions.push('请补充具体日期与时刻，或说清几分钟内。')
  if(t.deadlineAt!=null&&t.deadlineAt<=at){
    if(t.status==='draft')questions.push('截止时间已过，请确认新的日期与时间。')
    if(!['delivered','rating','done','closed'].includes(t.status))risks.push('已过截止时间，请及时与对方沟通。')
  }else if(t.deadlineAt!=null&&['agreed','picked','reconfirm'].includes(t.status)){
    if(t.duration!=null&&at+t.duration*1000>t.deadlineAt)risks.push('按预计步行时长有超时风险，请尽早提醒对方。')
    else if(t.deadlineAt-at<=600000)risks.push('距截止不足 10 分钟，请留意进度。')
  }
  if(t.timeKind==='after'&&t.earliestAt>at)risks.push('这是最早交接时间，不是截止时间。')
  if(t.delay && ['agreed','picked','reconfirm'].includes(t.status))risks.push('帮手已提醒可能延迟，约定时间仍按双方确认的版本。')
  return {questions,risks}
}
function assess(p,t,kind,pickup,dropoff){
  const pref=prefs(p.id),at=now()
  const jobs=(schedules.get(p.id)||[]).filter(row=>row.status!=='delivered')
  const walking=campusWalk(state.people,p,pickup,dropoff)
  const skilled=pref.skills.includes(kind)
  const paused=pref.status==='paused'||pref.status==='busy'&&(!pref.busyUntil||pref.busyUntil>at)
  const tooFar=walking.distance!=null&&walking.distance>pref.maxDistance
  const under=t.fee!=null&&t.fee<pref.minFee
  const full=jobs.length>=pref.maxOrders
  // 第 15 题邀请时另算：他在其他单里已报价、还没结的单也占名额
  const load=jobs.length+(hooks?offeredCounts[p.id]||0:0)
  // 明确的预约按约定时刻检查。范围、限时类按预计可达后还有无可用交集检查。
  const windowed=t.timeKind==='within'||t.timeKind==='range'
  const end=t.deadlineAt??Math.max(at,t.earliestAt??at)
  const start=windowed?Math.min(end,Math.max(at+(walking.duration??0)*1000,t.earliestAt??at)):end
  const exceptionConflict=!!(pref.exceptions.length&&!dayAvailable({...pref,slots:[]},start,end))
  const available=paused||full||exceptionConflict?false:t.earliestAt==null&&t.deadlineAt==null?null:dayAvailable(pref,start,end)
  const blocked=paused||full||tooFar||exceptionConflict
  const routeSeconds=walking.duration
  let backlog=0,multiConflict=false,via=null
  for(const row of jobs){
    const terminal=landmarks.find(s=>s.id===row.dropoffId)
    backlog+=row.duration||0
    const next=terminal&&pickup&&dropoff?campusWalk(state.people,terminal,pickup,dropoff).duration:null
    if(next!=null)via=Math.max(via??0,next)
    if(row.deadlineAt && t.deadlineAt && row.dropoffId!==dropoff?.id &&
      Math.abs(row.deadlineAt-t.deadlineAt)<Math.max(300,(next??routeSeconds??0))*1000)multiConflict=true
  }
  const total=backlog+(via??routeSeconds??0)
  const late=!!(t.deadlineAt&&at+total*1000>t.deadlineAt)
  const risks=[]
  if(paused)risks.push(pref.status==='paused'?'暂停接单':'当前忙碌')
  if(full)risks.push('同时履约数量已达上限')
  if(tooFar)risks.push('超出可步行范围')
  if(exceptionConflict)risks.push('已明确该时段不可用')
  else if(!paused&&!full&&available===false)risks.push('不在常用时段')
  if(under)risks.push('低于最低积分，可协商加价')
  if(multiConflict)risks.push('其他任务时限与路线可能冲突')
  if(late)risks.push('预计赶不上截止时间')
  if(routeSeconds==null)risks.push('路线未确定')
  if(jobs.length&&!full)risks.push('另有进行中的任务')
  return {...walking,skilled,available,blocked,risks,
    riskScore:Number(late)*8+Number(multiConflict)*4+Number(under)*2+Number(jobs.length>0),
    workloadSeconds:total,activeCount:jobs.length,
    flags:{paused,full:load>=pref.maxOrders,tooFar,exceptionConflict,load,start,end}}
}
function match(t) {
  if(hooks)return rank15(t)
  const pickup = locate(t.item), dropoff = locate(t.place), kind = category(t.item)
  const rows = state.people.filter(p=>p.id!==t.owner).map(p=>{
    const {id} = p
    const test=assess(p,t,kind,pickup,dropoff)
    if(!competition()){
      const when=minutes(t.deadline)
      const [start,end]=p.free.split('–').map(minutes)
      test.available=when===null?null:when>=start&&when<=end
      test.blocked=false;test.riskScore=0;test.risks=[]
    }
    const c = t.candidates.find(c=>c.id===id && !reusable(t,c))
    const invited = !!c && c.status!=='filtered'
    const filtered = c ? c.status==='filtered' : !competition() && id==='agent1' && kind!=='还书'
    const reachable = connected.has(id) || invited
    const waiting = !invited && t.status==='matching' && t.candidates.filter(active).length>=capacity(t)
    const group = filtered || (!invited&&test.blocked) || ['declined','closed'].includes(c?.status) ? 3 :
      !reachable ? 2 : waiting ? 1 : 0
    let reason
    if (filtered) reason = c?.reason || '仅接还书，按规则筛选'
    else if (invited) reason = ({pending:'已询问，等主人答复',offered:'已报价',declined:'已婉拒',closed:'询问已结束',selected:'已选中'})[c.status]
    else if (t.helper) reason='已选定帮手，未询问'
    else if (!connected.has(id)) reason='离线，未询问'
    else if (test.blocked)reason='暂不匹配'
    else if (waiting) reason=t.rematching ? '正在依次询问，等待上一位答复' : '已有三位收到邀请，等候空位'
    else reason='在线，授权后询问'
    if(reachable&&test.risks.length)reason+='，'+test.risks.join('，')
    const {workloadSeconds,activeCount,flags,...publicRow}=test
    return {id,...publicRow,reason,invited,group}
  })
  rows.sort((a,b)=>a.group-b.group || Number(b.skilled)-Number(a.skilled) ||
    Number(b.available)-Number(a.available) || a.riskScore-b.riskScore ||
    (a.distance??Infinity)-(b.distance??Infinity))
  return {category:kind,pickup,dropoff,rows:rows.map(({group,riskScore,...row},i)=>({...row,rank:i+1}))}
}
function decorate(t,owner){
  const ranking=match(t)
  const {questions,risks}=flags(t)
  const alternatives=[]
  if(hooks&&owner&&t.status==='matching'&&!t.candidates.some(active)&&t.stuck?.tips)alternatives.push(...t.stuck.tips)
  else if(owner&&t.status==='matching'&&!t.candidates.some(active)){
    if(t.deadlineAt&&t.deadlineAt<=now())alternatives.push('时间已过，请更新委托时间后再试。')
    else if(!ranking.rows.some(r=>connected.has(r.id)))alternatives.push('目前没有其他同学在线，可以等同学上线后自动询问。')
    else {
      const nearby=ranking.rows.filter(r=>connected.has(r.id)&&!r.invited)
      if(nearby.some(r=>r.risks.includes('超出可步行范围')))alternatives.push('可以换到取货点附近交接，缩短步行路程。')
      if(nearby.some(r=>r.risks.includes('已明确该时段不可用')))alternatives.push('这个时段有人无法接单，可以换个时间再问。')
      if(!alternatives.length)alternatives.push('目前没有可接单的同学，可以等其他人上线，或调整时间、地点和积分后重新询问。')
    }
  }
  const selected=ranking.rows.find(r=>t.helper===r.id)
  if(selected&&t.status==='reconfirm')risks.push(...selected.risks)
  const candidates=t.candidates.map(c=>{
    if(!competition()||!active(c)||!c.proposal)return c
    const p=c.proposal
    const assessment=assess(agents.get(c.id).profile,p,category(p.item),locate(p.item),locate(p.place))
    return {...c,proposal:{...p,risks:[...flags(p).risks,...assessment.risks]}}
  })
  return {...t,candidates,questions,risks,alternatives,match:ranking}
}
const blank = () => ({parse:null})
const state = {version:0, people:[], task:null, messages:[], inference:blank()}
let configRevision = 0
function configure(data) {
  const status = llm.configure(data)
  configRevision++
  return status
}
// 所有 HTTP 和 SSE 快照都经过同一处身份过滤。
function snapshot(me) {
  if (me === binding.owner) return {...state,me,landmarks,task:state.task ? decorate(state.task,true) : null}
  const {people,version,task:t} = state
  const view = {people,version,me,landmarks,task:null,messages:[],inference:blank()}
  if (!t || t.status === 'draft') return view
  const own = t.candidates.find(c=>c.id===me)
  if (!own) return view
  view.messages = state.messages.filter(m=>m.from===me || m.to===me)
  view.inference[me] = state.inference[me]
  if ((t.helper && t.helper !== me) || (t.rematching && !active(own)) || (competition()&&['closed','declined'].includes(own.status))) {
    // 只展示该人最后收到的条款。重新询问和改约都可能产生新的个人版本。
    const last = view.messages.findLast(m=>['REQUEST','REVISE','COUNTER','ACCEPT','PROPOSE'].includes(m.type)&&m.payload.item)
    view.task = {id:t.id,owner:t.owner,rev:last.rev,status:'closed',rematching:false,raw:'',...last.payload,
      candidates:[own],helper:null,approvals:{blue:false,helper:false},ratings:{blue:null,helper:null}}
  } else {
    const {draftHistory,rounds,firstOfferRound,roundsExhausted,stuck,phase,phaseCause,rematchAt,...safeTask}=t
    view.task = {...safeTask,raw:'',candidates:[own]}
    // 帮手只知道自己在第几轮，不返回同一轮的其他人、分数和排序明细
    if(rounds)view.task.myRound=own.round??null
  }
  view.task=decorate(view.task,false)
  view.task.match.rows = view.task.match.rows.filter(row=>row.id===me)
  return view
}
function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), {status})
}
function clean(value, limit, name) {
  const str = typeof value === 'string' ? value.normalize('NFKC').trim() : ''
  check(str && str.length <= limit, '请填写' + name + '，最多 ' + limit + ' 字')
  check(!/[<>]|(?:\d[\s-]*){7}|@|(?:电话|手机|微信|学号|身份证|取件码|手机号|真实姓名|支付宝|银行卡|收款码)|https?:\/\//i.test(str.replace(/20\d\d-\d\d-\d\d/g,'')), '仅限虚构演示，请去掉联系方式、敏感信息或链接')
  return str
}
function amount(n) {
  check(Number.isInteger(n) && n >= 1 && n <= 50, '请输入 1 到 50 之间的整数积分')
  return n
}
function terms(data) {
  return {
    item:clean(data.item,120,'任务内容'), place:clean(data.place,50,'交接地点'),
    deadline:clean(data.deadline,40,'送达时间'), fee:amount(data.fee)
  }
}
function route(from, to, type, text, payload = {}, trace) {
  const {id:taskId, rev,owner} = state.task
  check(from!==to && agents.has(from) && agents.has(to) && (from===owner || to===owner),'消息参与者与本单不符',409)
  const msg = {id:randomUUID(),taskId,rev,from,to,type,text,payload,time:new Date(now()).toISOString()}
  if (trace) msg.trace=trace
  state.messages.push(msg)
  agents.get(to).receive(msg)
}
function meeting(t) {
  return t.deadline + '，' + t.place
}
const voices = [
  ['先核对一下时间，再请主人确认。','核对好了，主人同意了。'],
  ['我轻声问问主人。','主人说可以，约好啦。'],
  ['我马上问主人！','好消息，主人点头啦！'],
  ['我去问问主人能不能接！','主人说没问题！'],
  ['等我和主人对一下时间。','主人已确认时间。'],
  ['我去问问主人，稍等呀。','主人愿意帮忙啦！']
]
function checkAvailability(id,card,allowCounter=false){
  if(!competition())return
  validTime(card)
  check(allowCounter||card.fee>=prefs(id).minFee,'低于帮手设置的最低积分，请协商新价格。',409)
  const evalNow=assess(agents.get(id).profile,card,category(card.item),locate(card.item),locate(card.place))
  check(!evalNow.blocked,'目前无法接单，'+evalNow.risks[0]+'。请调整条款或改请其他同学。',409)
}
function agreement(task,offer,helper){
  const pickup=locate(offer.item),dropoff=locate(offer.place)
  const {distance,duration}=campusWalk(state.people,agents.get(helper).profile,pickup,dropoff)
  const previous=task.proposal??{...terms(task),...takeTime(task),by:task.owner,rev:task.rev-1}
  Object.assign(task,terms(offer),takeTime(offer),{previous,proposal:offer,helper,status:'reconfirm',rematching:false,
    distance,duration,pickupId:pickup?.id??null,dropoffId:dropoff?.id??null,approvals:{blue:false,helper:false},delay:null})
  const c=task.candidates.find(c=>c.id===helper)
  Object.assign(c,{status:'selected',proposal:offer,fee:offer.fee,reason:'等待双方确认同一版约定'})
}
function review(c){
  delete c.recommendation
  delete c.suggestedFee
  state.inference[c.id]=defaultTrace()
  inbox.add(c.id)
}
class Agent {
  constructor(i) {
    this.policy = i===1 ? 0 : i%3===2 ? 1 : 2
    const group = Math.floor((i-1)/3)
    this.area = i ? places[group] : '三栋'
    this.specialty = ['带饭','快递','打印'][(group + Math.max(0,this.policy)) % 3]
    this.voice = voices[i%voices.length]
    this.id = i ? 'agent' + i : 'blue'
    const [x,y] = locations[i]
    const skills = i===2 ? ['带饭','快递'] : i===3 ? ['带饭','打印'] : i===0 ? ['带饭'] : this.policy ? [this.specialty] : ['还书']
    const preference=competition() && i===1 ? '只接还书，其他委托建议婉拒，由本人确认' : policies[this.policy]
    this.profile = {
      x,y,skills,
      id:this.id,name:names[i],owner:owners[i],color:colors[i%colors.length],
      building:this.area === '图书馆' ? '八栋' : this.area,
      free:['11:30–13:30','11:00–19:00','12:00–18:30','10:00–20:00'][i%4],
      personality:['细心靠谱','温和慢热','爽快健谈','热心直接','安静守时','开朗随和'][i%6],
      rule:i ? preference + '，常去' + this.area + (this.policy ? '，擅长' + skills.join('、') : '') : '报价和条款变更都交给主人确认'
    }
  }
  receive(msg) {
    const {type,from,payload} = msg
    const task = state.task
    check(msg.to===this.id && msg.taskId===task.id && msg.rev===task.rev,'消息与本单版本不符',409)
    const local = task.candidates.find(c=>c.id===this.id)
    if (type==='PICKUP') {
      task.status='picked'
      task.pickedAt=now()
      // 从已确认的取货点重算剩余路程，其他任务不再重复占用第一段步行时间。
      const pickup=locate(task.item),dropoff=locate(task.place)
      if(pickup&&dropoff){
        const {distance,duration}=campusWalk(state.people,pickup,pickup,dropoff)
        Object.assign(task,{distance,duration})
      }
      return
    }
    if (type==='DELAY') {
      task.delay=payload.text
      task.delayedAt=now()
      return
    }
    if (competition() && type==='DECLINE' && payload.reason==='revision'){
      const c=task.candidates.find(c=>c.id===task.helper)
      Object.assign(c,{status:'declined',reason:msg.text})
      Object.assign(task,{helper:null,status:'matching',rematching:true,approvals:{blue:false,helper:false},
        proposal:null,previous:null,distance:null,duration:null,dropoffId:null,pickupId:null,delay:null})
      if(hooks)Object.assign(task,{phase:(task.phase||1)+1,phaseCause:'rematch',rematchAt:(task.rounds||[]).length,
        roundsExhausted:false,stuck:null})
      for(const row of task.candidates){
        Object.assign(row,{fee:null,proposal:null,previous:null})
        delete row.recommendation
        delete row.suggestedFee
      }
      return
    }
    if(type==='COUNTER'){
      Object.assign(local,{status:'pending',fee:null,reason:'收到新的协商条件',previous:local.proposal,proposal:payload})
      review(local)
      return
    }
    if(competition() && type==='ACCEPT')return agreement(task,payload,this.id)
    if(competition() && type==='REVISE'){
      agreement(task,payload,task.helper)
      review(task.candidates.find(c=>c.id===task.helper))
      return
    }
    if (type==='DELIVER') {
      task.deliveredAt=now()
      task.status='delivered'
      return
    }
    if (type==='RECEIVE') {
      task.status='rating'
      return
    }
    if (type==='RATE') {
      task.ratings[payload.role]=payload.stars
      if(task.ratings.blue && task.ratings.helper)task.status='done'
      return
    }
    if (type==='ACCEPT') {
      Object.assign(local,{status:'selected',reason:'双方已确认'})
      Object.assign(task,{helper:this.id,status:'agreed',rematching:false,fee:payload.fee,approvals:{blue:true,helper:true}})
      return
    }
    if (type==='CLOSE' || type==='DECLINE' && from===task.owner) {
      Object.assign(local,type==='CLOSE' ? {status:'closed',reason:'已有同学接单'} :
        {status:'declined',fee:null,reason:'发起方已婉拒这份报价'})
      return
    }
    if (type==='APPROVE') {
      task.approvals[payload.role] = true
      if (task.approvals.blue && task.approvals.helper) {
        task.status='agreed'
        task.candidates.find(c=>c.id===task.helper).reason='双方已确认'
      }
      return
    }
    if (type==='REVISE') {
      Object.assign(task,payload,{status:'reconfirm',approvals:{blue:false,helper:false}})
      Object.assign(local,{fee:payload.fee,reason:'条款已更新，等待重新确认'})
      if (competition()) {
        delete local.recommendation
        delete local.suggestedFee
        state.inference[this.id]=defaultTrace()
        inbox.add(this.id)
      }
      return
    }
    if (type === 'REQUEST') {
      inbox.add(this.id)
      if (competition()) {
        // 只记录真实邀请。模型返回前不生成代理回复或报价。
        const list = state.task.candidates
        const i = list.findIndex(c=>c.id===this.id)
        const reply = {id:this.id,status:'pending',fee:null,reason:'正在请赛方模型评估，主人也可以直接决定'}
        if (i<0) list.push(reply)
        else list[i] = reply
        return
      }
      if (this.policy === 0 && category(payload.item)!=='还书') {
        inbox.delete(this.id)
        const reason = '主人只接还书委托，这次帮不上忙'
        return route(this.id, from, 'REFUSE', reason, {reason})
      }
      const fee = Math.min(50, payload.fee + Number(this.policy === 1))
      const reason = fee === payload.fee ? '可以按原价帮忙，等主人确认' : '建议加 1 积分，等主人确认'
      const proposal = fee === payload.fee ? '按原价' : '想加 1 积分'
      return route(this.id, from, 'CONSULT', meeting(payload)+'，'+proposal+'。'+this.voice[0], {fee,reason})
    }
    if (this.id !== task.owner) return
    const c = state.task.candidates.find(c=>c.id===from)
    if (type === 'CONSULT' && payload.advisory) {
      if (c.status==='pending') c.fee=payload.fee
      Object.assign(c,{recommendation:payload.recommendation,suggestedFee:payload.fee,reason:msg.text})
      state.inference[from]=msg.trace
      return
    }
    if (type === 'REFUSE' || type === 'CONSULT') {
      const reply = {id:from,status:type==='REFUSE'?'filtered':'pending',fee:payload.fee??null,reason:payload.reason}
      // 新询问不能继承上一轮的报价，也不复用旧协商中等待模型返回的对象。
      if (c) state.task.candidates[state.task.candidates.indexOf(c)] = reply
      else state.task.candidates.push(reply)
      if (type==='CONSULT') msg.trace=defaultTrace()
    }
    if(type==='PROPOSE'&&competition()){
      Object.assign(c,{status:'offered',fee:payload.fee,reason:msg.text,previous:c.proposal??null,proposal:payload})
      return
    }
    if (type === 'PROPOSE') Object.assign(c,{status:'offered',fee:payload.fee,reason:'主人已同意按此报价帮忙'})
    if (type === 'DECLINE') {
      Object.assign(c,{status:'declined',fee:null,reason:msg.text})
      if(payload.reason==='revision') {
        Object.assign(task,{helper:null,status:'matching',rematching:true,approvals:{blue:false,helper:false}})
        for(const row of task.candidates)row.fee=null
      }
    }
  }
}
for (let i=0;i<24;i++) {
  const agent = new Agent(i)
  agents.set(agent.id,agent)
  state.people.push(agent.profile)
}
// 阿栗的过滤规则在本地运行。改约拒绝后按新条款排序，一次只向一人发出新询问。
function invite(t) {
  if(hooks)return progress(t)?['round']:[]
  const publicTerms = terms(t)
  if(competition()&&t.deadlineAt&&t.deadlineAt<=now())return []
  const ask = id => route(t.owner,id,'REQUEST',t.item+'，'+t.deadline+'送到'+t.place+'，'+t.fee+' 积分',
    competition()?{...publicTerms,...takeTime(t)}:publicTerms)
  if (!competition() && t.owner!=='agent1' && !t.candidates.length && category(t.item)!=='还书') ask('agent1')
  const ranking = match(t).rows
  const added = []
  for (const {id,blocked} of ranking) {
    if(blocked)continue
    if (t.candidates.filter(active).length>=capacity(t)) break
    if (!connected.has(id) || t.candidates.some(c=>c.id===id && !reusable(t,c))) continue
    if (!competition() && id==='agent1' && category(t.item)!=='还书') continue
    ask(id)
    state.inference[id]=defaultTrace()
    added.push(id)
  }
  const priority = id => ranking.find(r=>r.id===id).rank
  if (added.length) t.candidates.sort((a,b)=>Number(b.status==='filtered')-Number(a.status==='filtered') || priority(a.id)-priority(b.id))
  return added
}
// ===== 第 15 题：一套派单（钩子模式）=====
// 排序、轮次与模拟同学都写在本单状态里；对话区、操作区、地图、订单栏和抽屉都读这一份。
function install(h){
  hooks=h
  for(const agent of agents.values()){
    const d=h.prefsDefaults(agent.id)
    if(!d)continue
    const p=agent.profile
    p.free=h.freeText(d.slots)
    p.skills=[...d.skills]
    p.rule=agent.id==='blue'?p.rule:'接不接由本人决定，常去'+agent.area+'，擅长'+p.skills.join('、')
  }
  return module.exports
}
function matchInfo(){
  return hooks?Object.fromEntries(state.people.map(p=>[p.id,hooks.info(p.id)])):null
}
const order15=new Map()
const personIndex=id=>order15.get(id)??(order15.size||state.people.forEach((p,i)=>order15.set(p.id,i)),order15.get(id))
// 这个人能否在本版本里被问：已问过（含等待、报价、明确婉拒）不再打扰；改约换人沿用 11 的规则
function askable(t,c){
  if(!c)return true
  if(t.rematching)return reusable(t,c)&&(c.roundKey??0)<=(t.rematchAt??0)
  return c.askRev!==t.rev&&!['pending','offered','declined','selected'].includes(c.status)
}
function rank15(t){
  const pickup=locate(t.item),dropoff=locate(t.place),kind=category(t.item)
  const labels={pending:'已邀请，等本人答复',offered:'已报价',declined:'已婉拒',closed:'这次邀请已结束',selected:'已选中'}
  const rows=state.people.filter(p=>p.id!==t.owner).map(p=>{
    const {id}=p
    const test=assess(p,t,kind,pickup,dropoff)
    const pref=prefs(id)
    const ev=hooks.evaluate({id,credit:creditMap?.[id],a:{...test,...test.flags,activeCount:test.flags.load},kind,fee:t.fee,minFee:pref.minFee,start:test.flags.start,end:test.flags.end})
    const c=t.candidates.find(c=>c.id===id)
    const invited=!!c&&!askable(t,c)
    const reason=invited?(c.timeout?'超时未回':labels[c.status]||'已邀请'):ev.excluded?hooks.excludeLabels[ev.excluded]:ev.reasonText
    const {workloadSeconds,activeCount,flags,riskScore,...publicRow}=test
    return {id,...publicRow,blocked:!!ev.excluded,excluded:ev.excluded,reason,invited,online:connected.has(id),
      score:ev.score,factors:ev.factors,willParts:ev.willParts,reasonText:ev.reasonText,highlights:ev.highlights,round:invited?c.round??null:null}
  })
  rows.sort((a,b)=>Number(a.blocked)-Number(b.blocked)||b.score-a.score||
    (a.distance??Infinity)-(b.distance??Infinity)||personIndex(a.id)-personIndex(b.id))
  return {category:kind,pickup,dropoff,rows:rows.map((row,i)=>({...row,rank:i+1}))}
}
const openRound=t=>{const r=t.rounds?.at(-1);return r&&!r.closedAt?r:null}
const phaseRounds=t=>(t.rounds||[]).filter(r=>r.phase===(t.phase||1))
function closeRound(t,reason){
  const r=openRound(t)
  if(!r)return
  r.closedAt=now()
  r.closeReason=reason==='offer'||reason==='revised'?reason:r.manual?'manual':r.timedOut?'timeout':reason
}
// 一个可问的人都没有时，按类别说明原因并给出建议
function stuckInfo(t,rows,kind){
  const counts={}
  for(const r of rows)if(r.excluded)counts[r.excluded]=(counts[r.excluded]||0)+1
  const declined=t.candidates.filter(c=>c.status==='declined'&&(c.phase??t.phase)===t.phase)
  const budget=declined.filter(c=>c.declineCode==='budget'&&Number.isFinite(c.declineMinFee)).map(c=>c.declineMinFee)
  const tips=kind==='offline'?hooks.suggestions({offline:1}):hooks.suggestions({quiet:counts.quiet||0,far:counts.far||0,full:counts.full||0,paused:counts.paused||0,budget,
    time:declined.filter(c=>c.declineCode==='time').length,neutral:declined.length,offline:kind==='offline'?1:0})
  return {kind,counts,tips}
}
function startRound(t,cause){
  t.rounds??=[]
  t.phase??=1
  const rows=rank15(t).rows
  const find=id=>t.candidates.find(c=>c.id===id)
  const pool=rows.filter(r=>!r.blocked&&askable(t,find(r.id))&&(connected.has(r.id)||standIns))
  if(!pool.length){
    const anyone=rows.some(r=>!r.blocked&&askable(t,find(r.id)))
    const asked=rows.some(r=>!r.blocked&&!askable(t,find(r.id)))
    t.stuck=stuckInfo(t,rows,anyone?'offline':asked||phaseRounds(t).length?'none':'hard')
    return false
  }
  const picked=pool.slice(0,t.rematching?1:hooks.perRound)
  const round={no:phaseRounds(t).length+1,phase:t.phase,rev:t.rev,startedAt:now(),cause,
    invited:picked.map(r=>r.id),live:picked.filter(r=>connected.has(r.id)).map(r=>r.id),
    notes:picked.map(r=>({id:r.id,highlights:r.highlights})),msgAt:state.messages.length}
  if(round.live.length)round.due=round.startedAt+hooks.replyMs
  t.rounds.push(round)
  Object.assign(t,{stuck:null,roundsExhausted:false})
  for(const r of picked){
    route(t.owner,r.id,'REQUEST',t.item+'，'+t.deadline+'送到'+t.place+'，'+t.fee+' 积分',{...terms(t),...takeTime(t),round:round.no})
    Object.assign(find(r.id),{round:round.no,roundKey:t.rounds.length,phase:t.phase,askRev:t.rev,live:connected.has(r.id),
      score:r.score,factors:r.factors,willParts:r.willParts,reasonText:r.reasonText})
    state.inference[r.id]=defaultTrace()
  }
  const priority=id=>rows.find(r=>r.id===id)?.rank??999
  t.candidates.sort((a,b)=>priority(a.id)-priority(b.id))
  return true
}
// 模拟同学扮演本人，走与真人相同的报价和婉拒消息
function simulate(t,c){
  const id=c.id,pref=prefs(id),{acceptRate}=hooks.info(id)
  const base=c.proposal??t
  const a=assess(agents.get(id).profile,base,category(base.item),locate(base.item),locate(base.place))
  const key=campusCode+'|'+t.id+'|'+t.rev+'|'+id
  let d=hooks.decide({inSlot:a.available!==false,fee:base.fee,minFee:pref.minFee,acceptRate,r:hooks.random(key),key})
  inbox.delete(id)
  if(d.offer){
    try{
      const offer=proposal({...terms(base),fee:d.fee,reason:''},base,id,t.rev)
      checkAvailability(id,offer)
      // 不复述地点和时间，条款在报价数据里；只说积分，避免被回复检查当成透露行踪
      route(id,t.owner,'PROPOSE',offer.fee===base.fee?'可以帮忙，按原约定 '+offer.fee+' 积分。':'可以帮忙，按我的最低 '+offer.fee+' 积分。',{...offer,simulated:true})
    }catch{d={offer:false,code:'time',reason:'这个时段不方便'}}
  }
  if(!d.offer)route(id,t.owner,'DECLINE',d.reason,{simulated:true,code:d.code})
  const record=t.candidates.find(x=>x.id===id)
  Object.assign(record,{simulated:true},d.offer?{}:{declineCode:d.code,declineMinFee:d.minFee??null})
  state.inference[id]={source:'rules',detail:'模拟同学按本人偏好答复'}
}
function standInReconfirm(t){
  if(!standIns||t.approvals.helper||connected.has(t.helper))return false
  const id=t.helper
  let ok=true
  try{checkAvailability(id,t)}catch{ok=false}
  inbox.delete(id)
  state.inference[id]={source:'rules',detail:'模拟同学按本人偏好答复'}
  const record=t.candidates.find(c=>c.id===id)
  if(record)record.simulated=true
  if(ok)route(id,t.owner,'APPROVE','确认第 '+t.rev+' 版约定',{role:'helper',simulated:true})
  else route(id,t.owner,'DECLINE','这个时段不方便，无法按第 '+t.rev+' 版接单',{reason:'revision',simulated:true})
  return true
}
// 每次动作和每次心跳都推进一次：超时、模拟同学答复、关轮、自动扩圈（最多 3 轮）
function progress(t){
  if(!hooks||!t)return false
  const before=state.messages.length+'|'+(t.rounds?.length??0)+'|'+t.status+'|'+JSON.stringify(t.stuck??null)+'|'+t.roundsExhausted
  for(let guard=0;guard<16;guard++){
    if(t.status==='reconfirm'){if(standInReconfirm(t))continue;break}
    if(t.status!=='matching'){closeRound(t,'offer');break}
    t.rounds??=[]
    t.phase??=1
    if(t.deadlineAt&&t.deadlineAt<=now()){
      if(!t.candidates.some(active))t.stuck={kind:'late',counts:{},tips:['时间已过，改一个新的时间再发']}
      break
    }
    const open=openRound(t)
    if(open?.due&&now()>=open.due){
      for(const c of t.candidates.filter(c=>c.status==='pending'&&c.live&&open.invited.includes(c.id))){
        route(t.owner,c.id,'CLOSE','5 分钟未答复，这次邀请结束了。')
        Object.assign(c,{reason:'超时未回',timeout:true})
        open.timedOut=true
      }
    }
    for(const c of t.candidates)if(c.status==='pending'&&standIns&&!connected.has(c.id))simulate(t,c)
    const offered=t.candidates.find(c=>c.status==='offered'&&c.round)
    if(offered&&t.firstOfferRound==null)t.firstOfferRound=offered.round
    if(t.candidates.some(active))break
    if(open)closeRound(t,'allDeclined')
    const last=phaseRounds(t).at(-1)
    if(last&&last.closeReason==='revised')break
    if(phaseRounds(t).length>=hooks.autoRounds){
      t.roundsExhausted=true
      t.stuck=stuckInfo(t,rank15(t).rows,'exhausted')
      break
    }
    if(!startRound(t,last?last.closeReason:t.phaseCause||'first'))break
  }
  const after=state.messages.length+'|'+(t.rounds?.length??0)+'|'+t.status+'|'+JSON.stringify(t.stuck??null)+'|'+t.roundsExhausted
  return before!==after
}
function presence(ids,onChange=()=>{}) {
  connected = new Set(ids)
  const t = state.task
  if(hooks){
    const before=JSON.stringify(t)
    if(t)progress(t)
    if(JSON.stringify(t)!==before)state.version++
    return dispatch(t,onChange)
  }
  const added = t?.status==='matching' ? invite(t) : []
  if (added.length) state.version++
  dispatch(t,onChange)
}
const defaultTrace = () => competition() ? {source:'pending',detail:'正在请赛方模型评估本次约定'} : {source:'rules',detail:'按本地规则处理'}
function traceOf(result) {
  const trace = result?.trace
  check(trace?.source==='llm' || (!llm.status().configured && trace?.source==='rules'),'缺少有效的处理记录')
  const value = {source:trace.source,detail:clean(trace.detail,120,'处理说明')}
  if (typeof trace.requestId==='string' && /^[a-zA-Z0-9._:-]{1,160}$/.test(trace.requestId)) value.requestId=trace.requestId
  if(trace.model==='qwen4-max') value.model=trace.model
  return value
}
// 仅校验模型返回的四项，不从原句推断或补写缺失值。
async function extract(raw,context) {
  try {
    const {id,name,personality}=agents.get(binding.owner).profile
    const result = await llm.parse(raw,{id,name,personality},context)
    const fields = result.terms
    const draft = {}
    for (const [key,max] of [['item',120],['place',50],['deadline',40]]) {
      draft[key] = fields[key]==='' ? '' : clean(fields[key],max,'内容')
    }
    draft.fee = fields.fee===null ? null : amount(fields.fee)
    return {draft,trace:traceOf(result)}
  } catch {
    if(hooks)try{
      // 第 15 题：模型拆卡失败时用规则预填，交给发单人核对
      const ruled=hooks.ruleParse(raw),prev=context.previous
      const draft={item:prev?.item||ruled.item,place:ruled.place||prev?.place||'',deadline:ruled.deadline||prev?.deadline||'',fee:ruled.fee??prev?.fee??null}
      for (const [key,max] of [['item',120],['place',50],['deadline',40]]) draft[key]=draft[key]?clean(draft[key],max,'内容'):''
      if(draft.fee!==null)draft.fee=amount(draft.fee)
      if(draft.item)return {draft,trace:{source:'rules',detail:'规则拆卡，请核对'}}
    }catch{}
    return {draft:context.previous??{item:'',place:'',deadline:'',fee:null},trace:{source:'manual',
      detail:(competition()?'赛方模型':'模型')+'未能生成任务卡，请重试或手动填写。'}}
  }
}
// 询问和改约按本人资料独立执行。已答复、已换人或已换版本的结果一律丢弃。
async function improve(t,id,onChange) {
  const c = t.candidates.find(c=>c.id===id)
  const offered=c.proposal,revision = configRevision, originalRev = t.rev, revised = t.status==='reconfirm'
  const current = () => revision===configRevision && state.task===t && t.rev===originalRev &&
    t.candidates.includes(c) && c.proposal===offered && (revised ? t.status==='reconfirm' && t.helper===id && !t.approvals.helper :
      t.status==='matching' && c.status==='pending')
  const {personality,rule,skills,free,building} = agents.get(id).profile
  const priv = privacyMap ? (privacyMap[id] || {building:'ask',free:'ask'}) : null
  const safeBuilding = priv ? (priv.building==='yes' ? building : '位置未公开') : building
  const safeFree = priv ? (priv.free==='yes' ? free : '未公开') : free
  const safeRule = priv && priv.building!=='yes' ? rule.replace(/常去[^，。；\s]+/g,'校内常驻') : rule
  const sanitizeAdviceText = raw => {
    if (!auditAdvice) return raw
    try {
      const check = auditAdvice(raw, id)
      if (check && check.ok === false) return '按主人当前偏好与时间评估，建议主人自行核对是否接单。'
    } catch {}
    return raw
  }
  try {
    const request=offered??t
    const pickup=locate(request.item),dropoff=locate(request.place)
    const {distance,duration,risks,workloadSeconds,activeCount,blocked,available,skilled}=assess(agents.get(id).profile,request,category(request.item),pickup,dropoff)
    const context={now:now(),createdAt:t.createdAt,...takeTime(request),preferences:prefs(id),risks,reason:request.reason,
      route:{distance,duration,pickupId:pickup?.id??null,dropoffId:dropoff?.id??null,workloadSeconds,activeCount},
      decision:{blocked,available,skilled}}
    const result = await llm.advise({id,personality,rule:safeRule,skills:[...skills],free:safeFree,building:safeBuilding},terms(request),c.fee??request.fee,schedules.get(id)??[],context)
    if (!current()) return
    const trace = traceOf(result)
    if (competition()) {
      const text = sanitizeAdviceText(clean(result.text,240,'建议'))
      const fee = amount(result.fee)
      const {recommendation} = result
      check(['offer','clarify','decline'].includes(recommendation),'无效建议')
      route(id,t.owner,'CONSULT',text,{...terms(request),...takeTime(request),fee,recommendation,advisory:true},trace)
    } else {
      const message = state.messages.findLast(m=>m.from===id && m.type==='CONSULT' && m.rev===originalRev)
      if (trace.source==='llm') message.text=sanitizeAdviceText(clean(result.text,120,'建议'))
      message.trace=trace
    }
    state.inference[id] = trace
  } catch {
    if (!current() || !competition()) return
    c.reason='赛方模型暂时无法提供建议，请主人自行决定'
    state.inference[id]={source:'unavailable',detail:c.reason}
  }
  onChange()
}
function authorize(a,me,t) {
  const owner = me === binding.owner
  const candidate = !owner && agents.has(me) && a.id === me
  const signedRole = owner ? 'blue' : (t?.helper && me===t.helper ? 'helper' : null)
  const allowed = {
    parse:owner,publish:owner,accept:owner,counter:owner,revise:owner || signedRole==='helper',receive:owner,reset:owner,
    offer:candidate,decline:owner || candidate,pickup:signedRole==='helper',delay:signedRole==='helper',deliver:signedRole === 'helper',
    approve:signedRole && a.role===signedRole,rate:signedRole && a.role===signedRole,
    rejectRevision:signedRole==='helper' && a.role==='helper',
    ...(hooks?{askMore:owner}:{})
  }
  check(Object.hasOwn(allowed,a.type),'未知操作')
  check(allowed[a.type],'当前身份无权执行该操作',403)
}
async function act(a,me,onChange=()=>{}) {
  authorize(a,me,state.task)
  if(a.orderId!==undefined)check(a.orderId===binding.id,'请核对当前订单编号',409)
  check(a.version === state.version,'其他窗口已更新，请按最新状态重试',409)
  const t = state.task
  if(a.rev!==undefined)check(a.rev===t?.rev,'条款已更改，请重新核对',409)
  const stage = (...allowed) => check(allowed.includes(t?.status),'当前进度不支持此操作',409)
  const role = () => check(['blue','helper'].includes(a.role),'请选择参与本次互助的主人')
  const tell = (type,text,payload) => route(a.role==='blue'?t.owner:t.helper,a.role==='blue'?t.helper:t.owner,type,text,payload)
  switch (a.type) {
    case 'reset':
      if(competition())stage('draft')
      state.task = null
      state.messages = []
      state.inference = blank()
      break
    case 'parse': {
      stage(undefined,'draft')
      clean(a.text,600,'委托')
      const raw = a.text.trim()
      const revision = configRevision
      const createdAt=t?.createdAt??now()
      let previous
      if(t){
        const card=a.previous??t
        previous={}
        for(const [k,n] of [['item',120],['deadline',40],['place',50]])previous[k]=card[k]?clean(card[k],n,'已有条款'):''
        previous.fee=card.fee==null||card.fee===''?null:amount(card.fee)
      }
      const {draft,trace} = await extract(raw,{previous,now:now(),createdAt,deadlineAt:t?.deadlineAt,earliestAt:t?.earliestAt,anchorAt:t?.anchorAt??createdAt,
        preferences:prefs(me),busy:schedules.get(me)??[]})
      check(state.version === a.version && revision === configRevision,'任务或模型配置已更新，请重新提交',409)
      state.inference = {...blank(),parse:trace}
      state.task = {id:binding.id??t?.id??randomUUID(),owner:binding.owner,rev:1,status:'draft',rematching:false,raw,...draft,createdAt,...anchored(draft.deadline,t),candidates:[],helper:null,
        approvals:{blue:false,helper:false},ratings:{blue:null,helper:null}}
      break
    }
    case 'publish':
      stage('draft')
      const card=terms(a)
      const when=anchored(card.deadline,t)
      validTime(when)
      Object.assign(t,card,when,{status:'matching'})
      invite(t)
      break
    case 'counter':
    case 'offer':
    case 'decline':
    case 'accept': {
      if(competition() && a.type==='decline' && t?.status==='reconfirm'){
        check(me===t.owner&&a.id===t.helper,'请核对所选帮手',403)
        check(!t.approvals.blue,'你已经确认过这版约定',409)
        route(me,t.helper,'DECLINE','发起人婉拒了这版约定，将重新询问。',{reason:'revision'})
        invite(t)
        break
      }
      stage('matching')
      const c = t.candidates.find(c=>c.id===a.id)
      check(c && ['pending','offered'].includes(c.status),'该同学当前无法参与',409)
      if (a.type === 'decline') check(me===t.owner ? c.status==='offered' : c.status==='pending','无法代替对方婉拒',403)
      if(competition()&&['offer','counter'].includes(a.type)){
        const counter=a.type==='counter'
        check(c.status===(counter?'offered':'pending'),'请等待另一方回应',409)
        const base=c.proposal??t
        const offer=proposal({...terms(base),...a,fee:amount(a.fee)},base,me,t.rev)
        checkAvailability(c.id,offer,counter)
        route(me,counter?c.id:t.owner,counter?'COUNTER':'PROPOSE',(counter?'发起人提议':'帮手提议')+
          meeting(offer)+'，'+offer.fee+' 积分。'+offer.reason,offer)
      }else if (a.type === 'offer') {
        check(c.status==='pending','这份询问已答复',409)
        const fee = amount(a.fee)
        route(c.id,t.owner,'PROPOSE',agents.get(c.id).voice[1]+meeting(t)+'，报 '+fee+' 积分。',{fee})
      } else if (a.type === 'decline') {
        if (c.status === 'offered') {
          route(t.owner,c.id,'DECLINE','谢谢你的报价，主人决定再看看。')
        } else {
          route(c.id,t.owner,'DECLINE','主人这次不方便帮忙')
        }
        invite(t)
      } else {
        check(c.status==='offered','请等待对方主人确认报价',409)
        if(competition()){
          check(c.proposal?.by===c.id,'请等待帮手提出完整条件',409)
          checkAvailability(c.id,c.proposal)
          t.rev++
          route(t.owner,c.id,'ACCEPT','已选择这份方案，请双方核对并确认第 '+t.rev+' 版。',{...c.proposal,rev:t.rev})
        }else route(t.owner,c.id,'ACCEPT','主人也同意啦！'+meeting(t)+'，'+c.fee+' 积分，就这么定了。',{fee:c.fee})
        for (const other of t.candidates) {
          if (!['pending','offered'].includes(other.status)) continue
          route(t.owner,other.id,'CLOSE','已找到帮手，谢谢你')
        }
      }
      break
    }
    case 'revise': {
      stage('agreed','reconfirm',...(competition()&&me===t.owner?['matching']:[]))
      const updated = terms(a)
      check(Object.keys(updated).some(key=>updated[key]!==t[key]),'请先修改至少一项约定')
      const offer=competition()?proposal(a,t,me,t.rev+1):updated
      if(competition()&&me===t.helper)checkAvailability(me,offer)
      t.rev++
      if(t.status==='matching'){
        for(const c of t.candidates.filter(active))route(me,c.id,'CLOSE','委托内容已更新，原报价失效。')
        if(hooks){
          // 第 15 题：派单中改委托，新版本从第 1 轮重新开始
          closeRound(t,'revised')
          Object.assign(t,updated,takeTime(offer),{rematching:false,phase:(t.phase||1)+1,phaseCause:'revised',roundsExhausted:false,stuck:null})
          invite(t)
          break
        }
        Object.assign(t,updated,takeTime(offer),{rematching:true})
        invite(t)
        break
      }
      route(me,me===t.owner?t.helper:t.owner,'REVISE','约定改为'+meeting(updated)+'，'+updated.fee+' 积分。请双方重新确认。'+(offer.reason||''),offer)
      break
    }
    case 'rejectRevision':
      stage('reconfirm')
      check(!t.approvals.helper,'你已经确认过这版约定',409)
      route(me,t.owner,'DECLINE','主人无法按第 '+t.rev+' 版约定接单，已婉拒。',{reason:'revision'})
      invite(t)
      break
    case 'approve':
      stage('reconfirm')
      role()
      check(!t.approvals[a.role],'已经确认过这版条款',409)
      checkAvailability(t.helper,t)
      tell('APPROVE','主人已确认第 '+t.rev+' 版约定',{role:a.role})
      break
    case 'pickup':
      stage('agreed')
      route(t.helper,t.owner,'PICKUP','已取货，正在前往交接点。')
      break
    case 'delay': {
      stage('agreed','picked')
      const text=clean(a.text,120,'延迟说明')
      route(t.helper,t.owner,'DELAY','可能延迟：'+text,{text})
      break
    }
    case 'deliver':
      stage(...(competition()?['picked']:['picked','agreed']))
      check(!competition()||!t.earliestAt||now()>=t.earliestAt,'还未到约定的最早交接时间')
      route(t.helper,t.owner,'DELIVER','已送达，请确认收到')
      break
    case 'receive':
      stage('delivered')
      route(t.owner,t.helper,'RECEIVE','已收到，谢谢帮忙')
      break
    case 'rate':
      stage('rating')
      role()
      check(Number.isInteger(a.stars) && a.stars>=1 && a.stars<=5,'请选择 1 到 5 星')
      check(!t.ratings[a.role],'你已评价过本次互助',409)
      tell('RATE','主人给出 '+a.stars+' 星评价',{role:a.role,stars:a.stars})
      break
    case 'askMore': {
      stage('matching')
      check(!t.candidates.some(c=>c.status==='offered'),'已有同学报价，请先处理报价',409)
      const waiting=t.candidates.filter(c=>c.status==='pending')
      const open=openRound(t)
      if(waiting.length){
        // 问下一轮：只关闭真人尚未答复的邀请
        for(const c of waiting){
          route(t.owner,c.id,'CLOSE','发单人已改问下一轮，这次邀请结束了。')
          Object.assign(c,{reason:'未答复，已改问下一轮',manual:true})
        }
        if(open)open.manual=true
        break
      }
      check(t.roundsExhausted||phaseRounds(t).length>=hooks.autoRounds,'正在派单，请稍候',409)
      check(startRound(t,'more'),'没有可以再问的同学了，可以调整时间、地点或积分',409)
      break
    }
    default: check(false,'未知操作')
  }
  if(hooks&&state.task)progress(state.task)
  for (const id of Object.keys(state.inference)) {
    if (state.inference[id]?.source!=='pending') continue
    if (state.task?.candidates.some(c=>c.id===id && c.status==='pending') ||
        state.task?.status==='reconfirm' && state.task.helper===id && !state.task.approvals.helper) continue
    state.inference[id]={source:'skipped',detail:'主人已做决定或本轮询问已结束'}
  }
  state.version++
  dispatch(t,onChange)
}
module.exports = {install,matchInfo,defaultPreferences,validatePreferences,parsePreferences,exportState,restoreState,flush,snapshot,act,presence,configure,status:llm.status}
