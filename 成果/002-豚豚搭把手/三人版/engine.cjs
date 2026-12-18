'use strict'
const {minutes,locate,category,landmarks,campusWalk} = require('./parse.cjs')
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
let schedules=new Map()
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
  // 不保留其他订单的 ID、原文、对象和金额，只传本人的履约时限。
  schedules=new Map()
  for(const [person,items] of Object.entries(context.busy||{})){
    if(!agents.has(person)||!Array.isArray(items))continue
    const records=items.filter(row=>row && typeof row.deadline==='string' && row.deadline.length<=40 &&
      ['agreed','reconfirm','delivered'].includes(row.status)).slice(0,12)
    schedules.set(person,records.map(({deadline,status})=>({deadline,status})))
  }
  Object.assign(state, saved ? structuredClone(saved) : {version:0,task:null,messages:[],inference:blank()})
  if(state.task)state.task.owner=owner
}
const capacity = t => t.rematching ? 1 : 3
// 关闭的询问只在新一轮改约被拒后可重开。明确婉拒过的人不再打扰。
const reusable = (t,c) => t.rematching && (c.status==='closed' || c.status==='filtered')
const active = c => c.status==='pending' || c.status==='offered'
let connected = new Set()
function match(t) {
  const pickup = locate(t.item), dropoff = locate(t.place), kind = category(t.item)
  const when = minutes(t.deadline)
  const rows = state.people.filter(p=>p.id!==t.owner).map(p=>{
    const {id} = p
    const skilled = p.skills.includes(kind)
    const [start,end] = p.free.split('–').map(minutes)
    const available = when===null ? null : when>=start && when<=end
    const walking=campusWalk(state.people,p,pickup,dropoff)
    const c = t.candidates.find(c=>c.id===id && !reusable(t,c))
    const invited = !!c && c.status!=='filtered'
    const filtered = c ? c.status==='filtered' : !competition() && id==='agent1' && kind!=='还书'
    const reachable = connected.has(id) || invited
    const waiting = !invited && t.status==='matching' && t.candidates.filter(active).length>=capacity(t)
    const group = filtered || ['declined','closed'].includes(c?.status) ? 3 :
      !reachable ? 2 : waiting ? 1 : 0
    let reason
    if (filtered) reason = c?.reason || '仅接还书，按规则筛选'
    else if (invited) reason = ({pending:'已询问，等主人答复',offered:'已报价',declined:'已婉拒',closed:'询问已结束',selected:'已选中'})[c.status]
    else if (t.helper) reason='已选定帮手，未询问'
    else if (!connected.has(id)) reason='离线，未询问'
    else if (waiting) reason=t.rematching ? '正在依次询问，等待上一位答复' : '已有三位收到邀请，等候空位'
    else reason='在线，授权后询问'
    if (reachable && available===false) reason+='，不在常用空闲时段'
    return {id,skilled,available,...walking,reason,invited,group}
  })
  // 先按可触达性分组；组内逐项比较，路近不能抵消任务不擅长或时段不符。
  rows.sort((a,b)=>a.group-b.group || Number(b.skilled)-Number(a.skilled) ||
    Number(b.available)-Number(a.available) || (a.distance??Infinity)-(b.distance??Infinity))
  return {category:kind,pickup,dropoff,rows:rows.map(({group,...row},i)=>({...row,rank:i+1}))}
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
  if (me === binding.owner) return {...state,me,landmarks,task:state.task ? {...state.task,match:match(state.task)} : null}
  const {people,version,task:t} = state
  const view = {people,version,me,landmarks,task:null,messages:[],inference:blank()}
  if (!t || t.status === 'draft') return view
  const own = t.candidates.find(c=>c.id===me)
  if (!own) return view
  view.messages = state.messages.filter(m=>m.from===me || m.to===me)
  view.inference[me] = state.inference[me]
  if ((t.helper && t.helper !== me) || (t.rematching && !active(own))) {
    // 只展示该人最后收到的条款。重新询问和改约都可能产生新的个人版本。
    const last = view.messages.findLast(m=>m.to===me && (m.type==='REQUEST' || m.type==='REVISE'))
    view.task = {id:t.id,owner:t.owner,rev:last.rev,status:'closed',rematching:false,raw:'',...last.payload,
      candidates:[own],helper:null,approvals:{blue:false,helper:false},ratings:{blue:null,helper:null}}
  } else {
    view.task = {...t,raw:'',candidates:[own]}
  }
  view.task.match = match(view.task)
  view.task.match.rows = view.task.match.rows.filter(row=>row.id===me)
  return view
}
function check(ok, message, status = 400) {
  if (!ok) throw Object.assign(new Error(message), {status})
}
function clean(value, limit, name) {
  const str = typeof value === 'string' ? value.normalize('NFKC').trim() : ''
  check(str && str.length <= limit, '请填写' + name + '，最多 ' + limit + ' 字')
  check(!/[<>]|(?:\d[\s-]*){7}|@|(?:电话|手机|微信|学号|身份证|取件码|手机号|真实姓名|支付宝|银行卡|收款码)|https?:\/\//i.test(str), '仅限虚构演示，请去掉联系方式、敏感信息或链接')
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
  const msg = {id:randomUUID(),taskId,rev,from,to,type,text,payload,time:new Date().toISOString()}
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
    if (type==='DELIVER') {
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
  const publicTerms = terms(t)
  const ask = id => route(t.owner,id,'REQUEST',t.item+'，'+t.deadline+'送到'+t.place+'，'+t.fee+' 积分',publicTerms)
  if (!competition() && t.owner!=='agent1' && !t.candidates.length && category(t.item)!=='还书') ask('agent1')
  const ranking = match(t).rows
  const added = []
  for (const {id} of ranking) {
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
function presence(ids,onChange=()=>{}) {
  connected = new Set(ids)
  const t = state.task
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
async function extract(raw) {
  try {
    const {id,name,personality}=agents.get(binding.owner).profile
    const result = await llm.parse(raw,{id,name,personality})
    const fields = result.terms
    const draft = {}
    for (const [key,max] of [['item',120],['place',50],['deadline',40]]) {
      draft[key] = fields[key]==='' ? '' : clean(fields[key],max,'内容')
    }
    draft.fee = fields.fee===null ? null : amount(fields.fee)
    return {draft,trace:traceOf(result)}
  } catch {
    return {draft:{item:'',place:'',deadline:'',fee:null},trace:{source:'manual',
      detail:(competition()?'赛方模型':'模型')+'未能生成任务卡，请重试或手动填写。'}}
  }
}
// 询问和改约按本人资料独立执行。已答复、已换人或已换版本的结果一律丢弃。
async function improve(t,id,onChange) {
  const c = t.candidates.find(c=>c.id===id)
  const revision = configRevision, originalRev = t.rev, revised = t.status==='reconfirm'
  const current = () => revision===configRevision && state.task===t && t.rev===originalRev &&
    t.candidates.includes(c) && (revised ? t.status==='reconfirm' && t.helper===id && !t.approvals.helper :
      t.status==='matching' && c.status==='pending')
  const {personality,rule,skills,free,building} = agents.get(id).profile
  try {
    const result = await llm.advise({id,personality,rule,skills:[...skills],free,building},terms(t),c.fee??t.fee,schedules.get(id)??[])
    if (!current()) return
    const trace = traceOf(result)
    if (competition()) {
      const text = clean(result.text,240,'建议')
      const fee = amount(result.fee)
      const {recommendation} = result
      check(['offer','clarify','decline'].includes(recommendation),'无效建议')
      route(id,t.owner,'CONSULT',text,{fee,recommendation,advisory:true},trace)
    } else {
      const message = state.messages.findLast(m=>m.from===id && m.type==='CONSULT' && m.rev===originalRev)
      if (trace.source==='llm') message.text=clean(result.text,120,'建议')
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
    parse:owner,publish:owner,accept:owner,revise:owner,receive:owner,reset:owner,
    offer:candidate,decline:owner || candidate,deliver:signedRole === 'helper',
    approve:signedRole && a.role===signedRole,rate:signedRole && a.role===signedRole,
    rejectRevision:signedRole==='helper' && a.role==='helper'
  }
  check(Object.hasOwn(allowed,a.type),'未知操作')
  check(allowed[a.type],'当前身份无权执行该操作',403)
}
async function act(a,me,onChange=()=>{}) {
  authorize(a,me,state.task)
  if(a.orderId!==undefined)check(a.orderId===binding.id,'请核对当前订单编号',409)
  check(a.version === state.version,'其他窗口已更新，请按最新状态重试',409)
  const t = state.task
  const stage = (...allowed) => check(allowed.includes(t?.status),'当前进度不支持此操作',409)
  const role = () => check(['blue','helper'].includes(a.role),'请选择参与本次互助的主人')
  const tell = (type,text,payload) => route(a.role==='blue'?t.owner:t.helper,a.role==='blue'?t.helper:t.owner,type,text,payload)
  switch (a.type) {
    case 'reset':
      state.task = null
      state.messages = []
      state.inference = blank()
      break
    case 'parse': {
      stage(undefined,'draft')
      clean(a.text,600,'委托')
      const raw = a.text.trim()
      const revision = configRevision
      const {draft,trace} = await extract(raw)
      check(state.version === a.version && revision === configRevision,'任务或模型配置已更新，请重新提交',409)
      state.inference = {...blank(),parse:trace}
      state.task = {id:binding.id??randomUUID(),owner:binding.owner,rev:1,status:'draft',rematching:false,raw,...draft,candidates:[],helper:null,
        approvals:{blue:false,helper:false},ratings:{blue:null,helper:null}}
      break
    }
    case 'publish':
      stage('draft')
      Object.assign(t,terms(a),{status:'matching'})
      invite(t)
      break
    case 'offer':
    case 'decline':
    case 'accept': {
      stage('matching')
      const c = t.candidates.find(c=>c.id===a.id)
      check(c && ['pending','offered'].includes(c.status),'该同学当前无法参与',409)
      if (a.type === 'decline') check(me===t.owner ? c.status==='offered' : c.status==='pending','无法代替对方婉拒',403)
      if (a.type === 'offer') {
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
        route(t.owner,c.id,'ACCEPT','主人也同意啦！'+meeting(t)+'，'+c.fee+' 积分，就这么定了。',{fee:c.fee})
        for (const other of t.candidates) {
          if (!['pending','offered'].includes(other.status)) continue
          route(t.owner,other.id,'CLOSE','已找到帮手，谢谢你')
        }
      }
      break
    }
    case 'revise': {
      stage('agreed','reconfirm')
      const updated = terms(a)
      check(Object.keys(updated).some(key=>updated[key]!==t[key]),'请先修改至少一项约定')
      t.rev++
      route(t.owner,t.helper,'REVISE','约定改为'+meeting(updated)+'，'+updated.fee+' 积分。请双方重新确认。',updated)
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
      tell('APPROVE','主人已确认第 '+t.rev+' 版约定',{role:a.role})
      break
    case 'deliver':
      stage('agreed')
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
    default: check(false,'未知操作')
  }
  for (const id of Object.keys(state.inference)) {
    if (state.inference[id]?.source!=='pending') continue
    if (state.task?.candidates.some(c=>c.id===id && c.status==='pending') ||
        state.task?.status==='reconfirm' && state.task.helper===id && !state.task.approvals.helper) continue
    state.inference[id]={source:'skipped',detail:'主人已做决定或本轮询问已结束'}
  }
  state.version++
  dispatch(t,onChange)
}
module.exports = {exportState,restoreState,flush,snapshot,act,presence,configure,status:llm.status}
