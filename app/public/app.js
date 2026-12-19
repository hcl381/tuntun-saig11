'use strict'
const $=id=>document.getElementById(id)
const e=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const samples=[
 ['食堂带饭','帮我从二食堂带份牛肉面，半小时内送到三栋楼下，愿意出5积分'],
 ['代取快递','帮我从东门驿站取个快递，今天18点前送到五栋楼下，愿意出8积分'],
 ['代拿资料','帮我从文印店带份打印资料，下午3点前送到图书馆门口，愿意出6积分']
]
const phase={closed:'已结束',draft:'待授权',matching:'协商中',agreed:'已达成',reconfirm:'待重签',delivered:'已送达',rating:'待互评',done:'已完成'}
let state,switcher='',edit=false,drawer='',busy=false,timer,typed=''
const person=id=>state.people.find(p=>p.id===id)||{name:'系统',owner:'系统'}
const avatar=p=>`<span class="avatar">${pet(p.color,p.id==='blue')}</span>`
const who=id=>`<button type="button" data-a="profile" data-id="${e(id)}" class="who">${avatar(person(id))}${e(person(id).name)}</button>`
const alertBox=$('notice')
let choices={}
const tip=text=>{
 clearTimeout(timer)
 const n=alertBox
 ;(document.querySelector('dialog[open]')||document.body).append(n)
 n.textContent=text;n.classList.add('show');timer=setTimeout(()=>n.classList.remove('show'),3300)
}
function button(action,label,id='',cls=''){
 return `<button type="button" class="${cls}" data-a="${action}" data-id="${e(id)}">${label}</button>`
}
const sites=[
 {site:'blue',id:'blue',name:'小蓝',owner:'小满',color:'#1586f5',job:'小蓝',brief:'细心靠谱，习惯先核对约定'},
 {site:'mint',id:'agent2',name:'小薄荷',owner:'小乔',color:'#20bdaa',job:'小薄荷',brief:'爽快健谈，擅长带饭和取快递'},
 {site:'peach',id:'agent3',name:'桃桃',owner:'陈晨',color:'#ef819d',job:'桃桃',brief:'热心直接，擅长带饭和打印'}
]
let site=sites.find(s=>'/'+s.site===location.pathname.replace(/\/$/,''))
const as=new URLSearchParams(location.search).get('as')
if(site?.site==='mint'&&/^agent(?:[1-9]|1[0-9]|2[0-3])$/.test(as||'')){
 site={...site,id:as,owner:'同学',name:'豚豚',brief:'查看邀请，决定是否帮忙',as}
}
const me=site?.id
let mine=me==='blue', role=mine?'blue':'helper'
const key='tuntun.session.'+me
let token=site?sessionStorage.getItem(key):'', source, pollId, transport=0
const artFor=p=>portrait.replace('#108afa',p.color).replace('xMidYMid slice','xMidYMid meet')
$('logo').innerHTML=pet(site?.color,true)
function online(ids=[]){
 const canSwitch=window.frameElement?.dataset.profile&&window.parent.tuntunCanSwitch
 $('presence').innerHTML=sites.map(p=>{
  const live=ids.includes(p.id)
  const label=e(p.owner)+'<span>'+(live?' 在线':' 离线')+'</span>'
  const cls='present'+(live?' live':'')
  return p.id!==me&&canSwitch?.(p.id)
   ?`<button class="${cls}" type="button" data-id="${e(p.id)}" title="切换到${e(p.owner)}">${label}</button>`
   :`<span class="${cls}">${label}</span>`
 }).join('')
 for(const b of $('presence').querySelectorAll('button'))b.onclick=()=>window.parent.tuntunSwitch(b.dataset.id)
}
function banner(message=''){
 $('recovery').hidden=!message
 $('recoveryText').textContent=message
}
function connection(live,text){
 $('sync').textContent=text
 $('sync').classList.toggle('ok',live)
}
async function api(path,data,auth=false){
 const headers={}
 if(auth)headers.Authorization='Bearer '+token
 if(data)headers['Content-Type']='application/json'
 const controller=new AbortController()
 const timeout=setTimeout(()=>controller.abort(),data?.type==='parse'?40000:auth&&data?.type?8500:5000)
 try{
  const response=await fetch('/api/'+path,{headers,method:data?'POST':'GET',body:data?JSON.stringify(data):undefined,signal:controller.signal,cache:'no-store'})
  const result=await response.json()
  if(!response.ok&&response.status<500)throw Object.assign(new Error(result.error||'请求失败'),{status:response.status})
  if(!response.ok)throw new Error()
  return result
 }catch(err){
  if(err.status)throw err
  throw new Error(controller.signal.aborted?'等待服务响应超时':'暂时无法连接服务，请检查服务连接')
 }finally{clearTimeout(timeout)}
}
function configured(model){
 if(model?.provider==='saig')return '赛方模型 '+e(model.model)+' · 委托仅限虚构信息'
 return model?.configured?'已配置 '+e(model.model)+' · 以每次运行记录为准':'未配置模型 · 当前使用本地规则'
}
let checkingStatus=false
async function status(){
 if(checkingStatus||state||token)return
 checkingStatus=true
 try{
  const s=await api('status')
  if(state||token)return
  online(s.online);connection(true,'服务已连接');banner()
  if(s.people&&$('extraId')&&!$('extraId').options.length){
   $('extraId').innerHTML=s.people.filter(p=>!sites.some(a=>a.id===p.id)).map(p=>`<option value="${e(p.id)}">${e(p.owner)} · ${e(p.name)}</option>`).join('')
   $('extraGo').href='/mint?as='+$('extraId').value
  }
  const alt=site?.as&&s.people?.find(p=>p.id===me)
  if(alt&&site.owner!==alt.owner){
   Object.assign(site,alt)
   document.title=site.owner+' · '+site.name+'站 | 豚豚搭把手'
   gate()
  }
  if($('modelState')){
   $('modelState').innerHTML=configured(s.model)
   document.querySelector('[data-a=config]').hidden=s.model?.provider==='saig'
   if(s.model?.provider==='saig')$('modelBox').hidden=true
  }
 }catch{if(!state&&!token){connection(false,'未连接，自动重试');banner('服务未连接，请检查服务连接。')}}finally{checkingStatus=false}
}
function monitor(){
 clearInterval(pollId);status()
 pollId=setInterval(()=>token&&!state?login():status(),3500)
}
function portal(){
 document.body.className='portal'
 $('links').innerHTML='<span class="label active">三人演示</span>'
 $('landing').innerHTML=`<section class="hero"><div>
 <h1>三位同学，一起搭把手</h1>
 <p>分别登录三个虚拟身份，由小满发出委托，另两站实时接收。</p>
 ${button('openAll',ic('group')+'一键打开三站','','primary')}
 </div>${campus}</section>
 <section class="stations">${sites.map(p=>`<a class="panel slot ${p.site}" href="/${p.site}" target="_blank" rel="noopener">
 ${artFor(p)}<div class="copy"><h2>${p.owner} <span>${p.job}</span></h2>
 <p>${p.brief}</p><div class="enter">进入${p.name}站 ${ic('arrow')}</div></div></a>`).join('')}</section>
 <div class="extra"><label for="extraId">其他同学</label><select id="extraId"></select><a id="extraGo" target="_blank" rel="noopener">打开登录页 ${ic('right',14)}</a></div>
 <section class="panel model"><div class="modelHead"><div><h2>${ic('bolt')}大模型设置</h2><p id="modelState">正在读取配置</p></div>
 ${button('config','连接模型','','line')}</div>
 <div id="modelBox" hidden><form id="modelForm" class="modelBody" autocomplete="off">
 <label class="key">兼容接口完整地址<input type="url" name="endpoint" required placeholder="https://…/v1/chat/completions"></label>
 <label>模型名<input name="model" required placeholder="填写服务端模型名"></label>
 <label>API Key（可选）<input type="password" autocomplete="off" name="key" placeholder="本地模型可留空"></label>
 <button type="submit" class="primary">应用设置</button>${button('rules','切回规则','','line')}</form>
 <div class="modelFoot">三站共用。启用后会把虚构委托发送到指定服务。请使用可信地址，勿填写真实个人信息。</div></div>
 </section>`
 monitor()
}
document.addEventListener('change',ev=>{if(ev.target.id==='extraId')$('extraGo').href='/mint?as='+ev.target.value})
function gate(){
 $('modes').innerHTML=''
 document.body.className=site.site+' gate'
 $('station').hidden=true
 $('links').innerHTML='<a href="/" class="line">三站入口</a>'
 $('landing').innerHTML=`<section class="panel gateInfo">${artFor(site)}<h1>你好，<span>${site.owner}</span></h1>
 <p>我是${site.name}，你的校园互助豚豚。<br>${site.brief}。</p>
 ${button('login',ic('user')+'以'+site.owner+'的身份登录','','primary')}
 <small>虚拟演示身份 · ${site.job} · 仅此标签页保存登录</small></section>`
 monitor()
}
async function saveModel(data){
 if(busy)return
 busy=true
 try{
  const m=await api('model',data)
  $('modelState').innerHTML=configured(m)
  $('modelForm').reset()
  $('modelBox').hidden=true
  tip(data.clear?'已切换到本地规则':'设置已更新，发起新需求时查看调用结果')
 }catch(err){tip(err.message)}
 finally{busy=false}
}
function renderTop(){
 const t=state.task
 const owner=button('owner',ic('send',17)+'找人帮忙'+badge('blue'),'',mine?'on':'')
 const helper=button('helper',ic('group',17)+'我来帮忙'+badge('helper'),'',mine?'':'on')
 $('modes').innerHTML=workspace?owner+helper:''
 for(const el of $('modes').children)el.setAttribute('aria-pressed',String(el.classList.contains('on')))
 $('links').innerHTML=button('people',ic('group',16)+'同学档案')+(!workspace&&mine?button('reset',ic('reset',16)+'重置'):'')+button('logout','退出登录')
 const petSettings=state.availability?button('settings',ic('user',16)+'我的豚豚','','setPet'):''
 $('chatTop').innerHTML=`<div class="roleName">${avatar(site)}${e(site.owner)} · ${e(site.name)}</div>${petSettings}<span class="label active">${phase[t?.status]||(mine?'新委托':'收件箱')}</span>`+(t?button('json',ic('route',16)+'豚豚协商过程'+(state.messages.length?'<span class="messageCount">· '+state.messages.length+'</span>':''),'','subtle'):'')
 renderOrders()
}
let workspace=null,newId='',navStamp=''
const selected={blue:'',helper:''},savedForms=new Map(),seen=new Map(),requests=new Map()
const ownerOf=t=>t?.owner||'blue'
const sender=t=>e(person(ownerOf(t)).owner)
const keyFor=()=>state?.task?.id||role
const listFor=which=>(workspace?.orders||[]).filter(o=>(ownerOf(o.task)===me)===(which==='blue')).reverse()
const unread=o=>o.task.status!=='draft'&&seen.get(o.task.id)!==o.version
function badge(which){
 const n=listFor(which).filter(unread).length
 return n?`<em class="unread" aria-label="${n} 笔未读">${n}</em>`:''
}
function markRead(){
 if(!workspace||!state?.task||window.frameElement?.hidden||document.hidden)return
 seen.set(state.task.id,state.version)
}
function renderOrders(){
 const bar=$('orderBar')
 if(!bar||!workspace)return
 const list=listFor(role)
 bar.hidden=!list.length
 if(bar.hidden){bar.innerHTML='';return}
 const row=o=>{
  const t=o.task
  return `<option value="${e(t.id)}">${unread(o)?'● ':''}${mine?'':sender(t)+' · '}${phase[t.status]} · ${e((t.item||t.raw||'待补充').slice(0,28))}</option>`
 }
 const draft=mine&&state.task?.status==='draft'
 bar.innerHTML=`<label for="orderPick">${mine?'发起':'收到'} ${list.length}</label><select aria-label="切换订单" id="orderPick">${mine&&!state.task?'<option value="">新委托</option>':''}${list.map(row).join('')}</select>`+
  (draft?button('reset','撤销草稿','','withdraw'):'')+(mine&&state.task?button('newOrder','＋ 新委托','','line'):'')
 $('orderPick').value=state.task?.id||''
}
function pendingProposal(task,form){
 if(!['counter','offer'].includes(form.id))return ''
 const candidate=task?.candidates?.find(c=>c.id===form.dataset.id)
 return JSON.stringify([candidate?.id,candidate?.status,candidate?.proposal])
}
function stash(){
 if(!workspace||!state)return
 const forms=Array.from($('dock').querySelectorAll('form'),form=>({
  id:form.id,proposal:pendingProposal(state.task,form),values:Object.fromEntries(new FormData(form))
 }))
 savedForms.set(keyFor(),{rev:state.task?.rev,phase:state.task?.status,version:state.version,edit,switcher,typed,choices,offerEdited,forms})
}
function project(s){
 const o=s.orders.find(x=>x.task.id===selected[role])
 const {orders,...common}=s
 return {...common,...(o||{task:null,version:0,messages:[],inference:{},pending:false})}
}
function activate(){
 state=project(workspace)
 mine=state.task?ownerOf(state.task)===me:role==='blue'
 const memo=savedForms.get(keyFor())
 const restore=memo&&memo.rev===state.task?.rev&&memo.phase===state.task?.status&&
   (memo.phase!=='draft'||memo.version===state.version)
 edit=restore&&memo.edit||false
 switcher=restore&&memo.switcher||''
 typed=restore&&memo.typed||''
 choices=restore&&memo.choices||{}
 offerEdited=!!(restore&&memo.offerEdited)
 if($('confirm').open)$('confirm').close()
 if(drawer==='json'){$('drawer').close();drawer=''}
 markRead()
 const pending=requests.get(state.task?.id||(mine?newId:''))
 submitting=pending?.type||''
 busy=!!pending
 online(state.online);render()
 if(restore)for(const entry of memo.forms){
  const form=$(entry.id)
  if(!form||pendingProposal(state.task,form)!==entry.proposal)continue
  for(const [name,value] of Object.entries(entry.values)){
   const input=form.elements.namedItem(name)
   if(input&&input.value!==value){
    input.value=value
    if(name==='deadline')input.dispatchEvent(new Event('input',{bubbles:true}))
   }
  }
 }
 activity(submitting)
}
function choose(which,id){
 if(!workspace)return
 const list=listFor(which)
 const nextUnread=role===which?list.find(unread)?.task.id:undefined
 const target=id??nextUnread??(list.some(o=>o.task.id===selected[which])?selected[which]:
   which==='helper'?list.find(unread)?.task.id||list[0]?.task.id||'':selected[which])
 if(target&&!list.some(o=>o.task.id===target))return
 if(role===which&&selected[role]===target){markRead();renderTop();return}
 stash()
 role=which;selected[role]=target
 activate()
}
function resetPerspective(){
 if(!workspace)return
 markRead()
 renderTop()
}
document.addEventListener('change',ev=>{
 if(ev.target.id==='orderPick')choose(role,ev.target.value)
})
document.addEventListener('visibilitychange',()=>{if(!document.hidden)resetPerspective()})
function update(s,isEvent=false){
 if(!Array.isArray(s.orders))return updateSingle(s,isEvent)
 if(s.me!==me||s.revision<workspace?.revision)return
 if(workspace&&JSON.stringify(workspace)===JSON.stringify(s))return
 const first=!workspace
 workspace=s
 if(site.as)Object.assign(site,s.people.find(p=>p.id===me))
 if(first){
  role='blue'
  selected.blue=listFor('blue')[0]?.task.id||''
 }
 if(newId&&s.orders.some(o=>o.task.id===newId)){
  if(!selected.blue)selected.blue=newId
  savedForms.delete('blue');newId=''
 }
 for(const which of ['blue','helper']){
  if(selected[which]&&!listFor(which).some(o=>o.task.id===selected[which])){
   savedForms.delete(selected[which]);selected[which]=''
  }
 }
 if(role==='helper'&&!selected.helper)selected.helper=listFor('helper')[0]?.task.id||''
 const next=project(s)
 if(first||state?.task?.id!==next.task?.id){activate();return}
 if(next.task?.status==='draft'&&state.version!==next.version){
  savedForms.delete(next.task.id);activate();return
 }
 updateSingle(next,true)
 markRead()
 const stamp=JSON.stringify(s.orders.map(o=>[o.task.id,o.version]))
 if(navStamp!==stamp){navStamp=stamp;renderTop()}
}
async function submitOrder(type,props,submit){
 if(!state||busy)return
 if(!workspace){
  busy=true;activity(type)
  try{await submit({type,version:state.version,...props})}
  catch(err){tip(err.message)}
  finally{busy=false;activity()}
  return
 }
 if(type==='reset'&&(!mine||state.task?.status!=='draft'))return
 if(!state.task&&(!mine||type!=='parse'))return
 const orderId=state.task?.id||(newId||=crypto.randomUUID())
 if(requests.has(orderId))return
 const action={type,orderId,version:state.version,...props}
 requests.set(orderId,action)
 busy=true;activity(type)
 try{
  await submit(action)
 }catch(err){tip(err.message)}
 finally{
  requests.delete(orderId)
  if((state.task?.id||(mine?newId:''))===orderId){busy=false;activity()}
 }
}
function compose(){
 return `<form id="compose"><textarea id="text" aria-label="互助需求" name="text" maxlength="600" placeholder="直接说说你的需求，时间、地点和积分都可以用自己的话说" required>${e(typed)}</textarea>
 <div class="under"><small>Enter 发送 · Shift + Enter 换行</small><button class="primary" type="submit">${ic('send',17)}发送</button></div></form>`
}
function welcome(){
 return `<div class="welcome">${avatar(site)}<h1>嗨，今天需要搭把手吗？</h1>
 <p>${state.model?.provider==='saig'?'说出需求，赛方模型会整理成可编辑的任务卡。':'把需求告诉我，我来找合适的同学。'}<br>发出委托前，我会先请你确认。</p>
 ${button('quick',`<strong>试一试</strong><span>${samples[0][1]}</span>${ic('arrow',19)}`,'','quick')}</div>`
}
function humanText(t){
 return `<div class="mineLine"><div>${e(t.raw)}</div></div>`
}
function bubble(id,text,meta=''){
 const p=person(id)
 return `<div class="msg">${avatar(p)}<div><b>${e(p.name)}</b><small>${meta}</small><p>${e(text)}</p></div></div>`
}
function terms(t,fee=t.fee){
 return `<div class="terms">${e(t.item)} · ${e(t.deadline)} · ${e(t.place)} · <b>${t.status==='matching'?(t.rematching?'新预算 ':'原预算 '):''}${fee} 积分</b></div>`
}
function editor(t){
 const retry=!edit&&state.inference?.parse?.source==='manual'
 return `<form id="edit">
 <h3>${edit?'修改约定 · 双方需重新确认':retry?'可手动填写任务卡，也可以重试识别':'核对任务卡，再授权'+e(site.name)+'发出'}</h3>
 <div class="grid">${[['item','任务内容',120,'请填写委托事项'],['place','交接地点',50,'例如 三栋楼下'],['deadline','送达时间',40,'例如 半小时内'],['fee','积分（1–50）',2,'1–50']].map(([k,label,len,ph])=>`<label class="${k}">${label}<input required name="${k}" value="${e(t[k])}" placeholder="${ph}" ${k==='fee'?'type="number" min="1" max="50" step="1"':'maxlength="'+len+'"'}></label>`).join('')}</div>
 <div class="actions">${edit?button('cancel','取消'):button('rewrite',ic('edit',16)+'重新描述')}${retry?button('retryParse','重试识别','','line'):''}<button type="submit" class="primary">${edit?'提交新约定':'授权发出'}${ic('arrow',17)}</button></div>
 </form>`
}
let submitting='',offerEdited=false
const adviceLabels={offer:'建议接单',clarify:'建议先核实',decline:'建议婉拒'}
function traceLabel(trace){
 return ({llm:state.model?.provider==='saig'?'赛方模型':'大模型',pending:'评估中',unavailable:'暂无建议',skipped:'评估结束',manual:'手动填写',rules:'本地规则'})[trace?.source]||''
}
function displayMessage(m){
 if(m.type!=='CONSULT'||!m.payload?.advisory)return m.text
 return adviceLabels[m.payload.recommendation]+' · 建议 '+m.payload.fee+' 积分。'+m.text+'（待主人决定）'
}
function activity(type=''){
 submitting=type
 if(type)$('dock').setAttribute('aria-busy','true')
 else $('dock').removeAttribute('aria-busy')
 if($('text'))$('text').readOnly=!!type
 if(state)explain()
}
function explain(){
 const traces=state.inference||{}
 const trace=traces[mine?'parse':me]
 const el=$('explain')
 el.setAttribute('role','status')
 const model=state.model?.provider==='saig'?'赛方模型 '+e(state.model.model):'模型'
 const loading=['parse','supplement'].includes(submitting)?(state.model?.configured||state.model?.provider==='saig'?'正在请'+model+' 理解需求，整理四项信息…':'正在整理需求…'):
    ['publish','revise','rejectRevision'].includes(submitting)&&state.model?.provider==='saig'?'正在发送约定，请受邀豚豚各自评估…':
    state.pending?'正在同步本轮委托与模型建议…':''
 el.classList.toggle('loading',!!loading)
 if(loading){el.innerHTML=loading;return}
 const description=trace?.source==='llm'&&state.model?.provider==='saig'?String(trace.detail||'').replace(/^赛方模型 +/,''):trace?.detail
 el.innerHTML=trace?`<b>${mine?'拆卡':'建议'} · ${traceLabel(trace)}</b>${e(description)}${trace.requestId?`<small class="requestId" title="${e(trace.requestId)}">ID ${e(trace.requestId)}</small>`:''}`:`<b>${site.job}</b>${configured(state.model)}`
}
function helperAdvice(c){
 if(!c)return ''
 return (c.recommendation?`<b>${adviceLabels[c.recommendation]} · 建议 ${c.suggestedFee} 积分</b> `:'')+e(c.reason)
}
function observation(t,retained){
 if(!state.messages.length)return `<div class="welcome">${avatar(site)}<h1>${t?.status==='draft'?'委托待授权':'暂无协同消息'}</h1><p>发出委托后，这里会按顺序显示豚豚之间的对话。</p></div>`
 return state.messages.map(m=>{
  const from=person(m.from),to=person(m.to)
  const trace=m.trace||(m.type==='CONSULT'&&m.rev===t?.rev?state.inference?.[m.from]:null)
  const mode=traceLabel(trace)
  return `<article class="eventRow">${avatar(from)}<div>
   <div class="eventWho"><b>${e(from.name)} · ${e(from.owner)}</b>${ic('arrow',14)}<span>${e(to.name)} · ${e(to.owner)}</span></div>
   <div class="eventInfo"><code>${e(m.type)}</code>第 ${e(m.rev)} 版${mode?' · '+mode:''}<time>${e(new Date(m.time).toLocaleTimeString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'}))}</time></div>
   <p>${e(displayMessage(m))}</p>${trace?.requestId?`<small class="requestId">ID ${e(trace.requestId)}</small>`:''}
   <details data-id="${e(m.id)}" ${retained.has(m.id)?'open':''}><summary>JSON 回执</summary><pre>${e(JSON.stringify(m,null,2))}</pre></details></div></article>`
 }).join('')
}
function stream(t){
 if(!t)return mine?welcome():`<div class="welcome">${avatar(site)}<h1>${site.name}正在等候委托</h1><p>同学授权发出后，任务会自动出现在这里。<br>我会替你核对条件，等你做决定。</p></div>`
 if(t.status==='draft')return humanText(t)+bubble(me,state.inference?.parse?.source==='manual'?'模型未能生成任务卡。可以重试，也可以直接手填，确认后我再联系同学。':[t.item,t.place,t.deadline,t.fee].every(Boolean)?'整理好啦！看看有没有要改的，确认后我再联系同学。':'还缺一些信息，请把任务卡补充完整。')
 return (mine?humanText(t)+bubble(me,'已按你的授权联系同学，以下是豚豚们的回复。'):'')+
 state.messages.filter(m=>!mine||!['REQUEST','CLOSE'].includes(m.type)||(m.type==='REQUEST'&&m.rev>1)).map(m=>{
  const trace=m.type==='CONSULT'&&(m.trace||(m.rev===t.rev&&state.inference?.[m.from]))
  const from=person(m.from),to=person(m.to)
  const route=m.rev>1?` · ${e(from.owner)} → ${e(to.name)} · ${e(to.owner)} · 第 ${m.rev} 版`:` → ${e(to.name)}`
  const text=mine&&m.type==='REQUEST'&&m.rev>1?'已重新询问'+to.owner+'，委托内容为'+m.text:displayMessage(m)
  return bubble(m.from,text,route+(trace?' · '+traceLabel(trace):''))
 }).join('')
}
function declinedRevision(){
 return [...state.messages].reverse().find(m=>m.type==='DECLINE'&&m.payload?.reason==='revision')
}
function matching(t){
 if(!mine){
  const c=t.candidates.find(c=>c.id===me)
  if(c?.status==='pending')return `<form id="offer"><h3>${sender(t)+(t.rematching?'更新了约定，请按第 '+t.rev+' 版重新报价':'想请你帮忙')}</h3>
  ${terms(t)}<p id="helperAdvice">${helperAdvice(c)}</p>
  <div class="actions"><label>报价 <input name="fee" type="number" min="1" max="50" step="1" required value="${c.fee??''}" placeholder="1–50"> 积分</label>${button('decline','婉拒',me,'line')}<button type="submit" class="primary">同意接单</button></div></form>`
  if(c?.status==='offered')return `<h3>你已报价 ${c.fee} 积分 · 等待${sender(t)}确认</h3>${terms(t)}`
  return `<h3>${e(c?.reason||'暂时没有可接的委托')}</h3>`
 }
 const rank=id=>t.match?.rows.find(r=>r.id===id)?.rank??999
 const available=t.candidates.filter(c=>['pending','offered'].includes(c.status)).sort((a,b)=>rank(a.id)-rank(b.id))
 const rejected=t.rematching&&declinedRevision()
 const previous=rejected?e(person(rejected.from).owner):'原帮手'
 if(t.rematching&&!available.length)return `<h3>${previous}已拒绝改约，正在寻找下一位</h3>${terms(t)}<p>暂时没有合适的同学。其他同学登录后会自动询问。</p>`
 if(!available.length)return '<h3>暂时没有可确认的报价</h3><p>等待其他同学上线，收到回复后会自动更新。</p>'+button(workspace?'newOrder':'reset','重新发起','','line')
 const title=t.rematching?previous+'已拒绝改约，已自动询问'+available.map(c=>e(person(c.id).owner)).join('、')
  :available.some(x=>x.status==='offered')?'选择同学，确认下方约定':'委托已发出 · 等待对方主人授权'
 return `<h3>${title}</h3>${terms(t)}
 ${available.map(c=>`<div class="candidate">${who(c.id)}<span class="fee">${c.fee==null?'待报价':(c.status==='pending'?'建议 ':'')+c.fee+' 积分'}</span>${c.status==='offered'?button('decline','婉拒报价',c.id)+button('accept','确认 '+c.fee+' 积分',c.id,'primary'):'<span class="waiting">待'+e(person(c.id).owner)+'确认</span>'}</div>`).join('')}`
}
function work(t){
 if(!t||switcher==='rewrite')return mine?compose():'<h3>等待同学发出任务</h3><p>无需刷新，收到后可选择同意、调整报价或婉拒。</p>'
 if(t.status==='closed'&&t.candidates.some(c=>c.id===me&&c.status==='declined')){
  const msg=[...state.messages].reverse().find(m=>m.type==='DECLINE'&&(m.from===me||m.to===me))
  const title=msg?.from===ownerOf(t)?sender(t)+'已婉拒你的报价':msg?.payload?.reason==='revision'?'你已拒绝接单':msg?.from===me?'你已婉拒本次委托':'本次委托已结束'
  return `<h3>${title}</h3><p>你不再参与这笔委托，后续无需操作。</p>`
 }
 if(t.status==='closed')return '<h3>本次委托已结束</h3><p>等待下一次互助。</p>'
 if(t.status==='draft'||edit)return editor(t)
 if(t.status==='matching')return matching(t)
 const other=mine?e(person(t.helper).owner):sender(t)
 if(t.status==='rating'||t.status==='done'){
  const rated=t.ratings[role]
  return `<h3>${t.status==='done'?'互助完成，谢谢彼此的帮忙！':rated?'已评价，等待'+other+'评价':'给'+other+'打个分吧'}</h3>
  <div class="rate">我评 ${other}<div class="stars">${[1,2,3,4,5].map(n=>rated?`<span class="${n<=rated?'lit':''}">${ic('star')}</span>`:button('star',ic('star'),role+n,choices[role]>=n?'lit':'')).join('')}</div>
  ${rated?'已评价':button('rate','提交评价',role,'line')}</div>`+(mine&&t.status==='done'?button(workspace?'newOrder':'reset','再发一单','','primary'):'')
 }
 const revise=mine?button('edit',ic('edit',16)+'修改约定'):''
 if(t.status==='reconfirm'){
  const canReject=!mine&&t.helper===me&&!t.approvals.helper
  return `<h3>约定有变 · 双方需重新确认</h3>${terms(t)}
  ${canReject&&state.model?.provider==='saig'?`<p>${helperAdvice(t.candidates.find(c=>c.id===me))}</p>`:''}
  ${canReject?'<p>拒绝后，系统会自动寻找下一位同学。</p>':''}
  <div class="actions">${revise}${canReject?button('rejectRevision','拒绝接单','','line'):''}${t.approvals[role]?'已确认，等待'+other:button('approve','确认第 '+t.rev+' 版',role,'primary')}</div>`
 }
 if(t.status==='delivered')return `<h3>${mine?other+' 已送达':'已送达，等待'+other+'收货'}</h3>${terms(t)}
 <div class="actions">${mine?button('receive','我已收到','','primary'):''}</div>`
 return `<h3>已和 ${other} 达成约定</h3>${terms(t)}
 <div class="actions">${revise}${mine?'等待'+other+'送达':button('deliver','确认送达','','primary')}</div>`
}
function render(keepForm=false){
 const t=state.task
 renderTop();refreshMap();explain()
 $('stream').innerHTML=stream(t)
 if(!keepForm)$('dock').innerHTML=work(t)
 $('dock').classList.toggle('active',!!t||!mine)
 $('stream').scrollTop=$('stream').scrollHeight
 for(const b of document.querySelectorAll('[data-a=star]'))b.title=b.dataset.id.slice(-1)+' 星'
 if(drawer)showDrawer(drawer)
}
function showDrawer(type,id=''){
 const panel=$('drawer').querySelector('.drawerbody')
 const retained=new Set([...(panel?.querySelectorAll('details[open]')||[])].map(el=>el.dataset.id))
 const position=panel?.scrollTop||0
 drawer=type
 let title,body
 if(type==='json'){
  title='豚豚协商过程 · '+state.messages.length
  body=`<p class="readNote">${ic('eye',15)} 仅显示${e(site.owner)}可见的消息，展开查看 JSON 回执。</p>`+observation(state.task,retained)
 }else{
  title='同学档案 · '+state.people.length
  body=state.people.map(p=>{
   const bldgText=p.building?e(p.building):'位置未公开'
   const freeText=state.availability?availabilityLabel(p.id):(p.free?'空闲 '+e(p.free):'空闲 未公开')
   const safeRule=p.rule?(p.id===me||p.building?p.rule:p.rule.replace(/常去[^，。；\s]+/g,'校内常驻')):''
   return `<article id="person-${e(p.id)}"><h3>${avatar(p)}${e(p.name)} <small>主人 · ${e(p.owner)}</small>${p.id===me?'<span class="label active">我的</span>':''}</h3>
  <p>${e(p.personality)} · ${bldgText} · ${freeText}</p><p>${state.availability?'公开标签 · '+e(p.skills?.join('、')||'未设置'):e(safeRule)}</p></article>`
  }).join('')
 }
 const d=$('drawer')
 d.innerHTML=`<div class="head"><h2 id="drawerTitle">${title}</h2>${button('close',ic('close')+'<span class="sr">关闭</span>')}</div><div class="drawerbody">${body}</div>`
 if(!d.open)d.showModal()
 else d.querySelector('.drawerbody').scrollTop=position
 if(id)$('person-'+id)?.scrollIntoView({block:'center'})
 if(id)$('person-'+id)?.classList.add('highlight')
}
function askReset(){
 $('confirm').innerHTML=`<h2 id="confirmTitle">${workspace?'撤销这份草稿？':'重置本次互助？'}</h2><p>${workspace?'仅移除这份未授权的委托，其他订单不受影响。':'当前任务和会话会从所有窗口清空，此操作无法撤销。'}</p><div class="actions">${button('close','取消')}${button('clear',workspace?'确认撤销':'确认重置','','primary')}</div>`
 $('confirm').showModal()
}
function updateSingle(s,isEvent=false){
 if(s.me!==me||s.version<state?.version)return
 if(state&&s.version===state.version){
  if(!isEvent||JSON.stringify(s)===JSON.stringify(state))return
  const changed=JSON.stringify(s.messages)!==JSON.stringify(state.messages)||JSON.stringify(s.inference)!==JSON.stringify(state.inference)
  state=s;online(s.online);refreshMap();explain()
  if(changed){
   const el=$('stream'),atEnd=el.scrollHeight-el.scrollTop-el.clientHeight<10
   el.innerHTML=stream(s.task)
   if(atEnd)el.scrollTop=el.scrollHeight
   if(drawer==='json')showDrawer(drawer)
   if(s.task?.status==='matching'&&$('offer')){
    const c=s.task.candidates.find(c=>c.id===me)
    $('helperAdvice').innerHTML=helperAdvice(c)
    if(!offerEdited)$('offer').elements.fee.value=c.fee??''
   }else if(!edit&&['matching','reconfirm'].includes(s.task?.status))$('dock').innerHTML=work(s.task)

  }
  return
 }
 const same=state?.task?.id===s.task?.id
 if(!same)choices={}
 const unchanged=same&&state?.task?.rev===s.task?.rev&&state?.task?.status===s.task?.status
 if(!unchanged)offerEdited=false
 const keepOffer=unchanged&&$('offer')?.elements.fee.value
 const keepEdit=unchanged&&$('edit')&&Object.fromEntries(new FormData($('edit')))
 const keepMode=unchanged&&edit
 state=s;switcher=unchanged?switcher:'';edit=keepMode;typed=unchanged?typed:''
 if(site.as)Object.assign(site,person(me))
 if($('confirm').open)$('confirm').close()
 const typing=previewPoll&&unchanged&&($('offer')&&s.task?.candidates.some(c=>c.id===me&&c.status==='pending')||keepEdit||$('compose'))
 online(s.online);render(typing)
 if(!typing&&keepEdit&&$('edit'))for(const [name,value] of Object.entries(keepEdit))$('edit').elements[name].value=value
 if(!typing&&same&&typeof keepOffer==='string'&&$('offer'))$('offer').elements.fee.value=keepOffer
}
// One stream and at most one background read per tab. A read can reconcile
// an uncertain write, but only the user may initiate another business action.
const previewPoll=window.TUNTUN_PREVIEW_POLL===true
let readJob,checkTimer,firstFrame,retryTimer,live=false,offline=false,uncertain=null
let leaseSupported=true,leased=false,streamAttempt=0
function stopLive(){
 clearTimeout(firstFrame);clearTimeout(retryTimer)
 source?.close();source=null;live=false
}
function stopTransport(){
 transport++;clearTimeout(checkTimer);stopLive()
 if(leased&&token){
  fetch('/api/presence',{method:'POST',keepalive:true,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{"leave":true}'}).catch(()=>{})
 }
 leased=false;readJob=null;offline=false
}
function expired(){
 logout()
 tip('登录已失效，请重新登录当前身份')
}
function scheduleRead(){
 clearTimeout(checkTimer)
 if(state&&token)checkTimer=setTimeout(()=>refresh(),previewPoll?1400:live&&!offline?8000:2500)
}
function displayConnection(){
 if(offline||uncertain){
  connection(false,'正在核对')
  banner(!state?'登录连接中断，正在自动重连。':uncertain?'提交结果待核对，恢复后请查看最新状态。':'连接中断，当前显示上次状态。正在自动重连。')
 }else if(previewPoll){
  connection(true,'定时同步正常')
  banner(state?.online.includes(me)?'':'正在恢复在线状态，已有委托仍会同步。')
 }else if(!live){
  connection(true,'定时同步')
  banner(state?.online.includes(me)?'实时连接中断，已切换为定时同步。':'实时连接中断，可查看已有委托，恢复在线后可接收新邀请。')
 }else{
  connection(true,'实时同步');banner()
 }
}
function retryStream(){
 stopLive()
 retryTimer=setTimeout(connectStream,Math.min(30000,5000*++streamAttempt))
}
function connectStream(){
 if(previewPoll||!state||!token)return
 stopLive()
 const stream=source=new EventSource('/api/events?token='+encodeURIComponent(token))
 const interrupted=()=>{
  if(source!==stream)return
  retryStream();displayConnection();refresh()
 }
 firstFrame=setTimeout(interrupted,5000)
 stream.onerror=interrupted
 stream.onmessage=event=>{
  if(source!==stream)return
  const recovering=!live&&(streamAttempt>0||offline)
  clearTimeout(firstFrame);live=true;streamAttempt=0
  update(JSON.parse(event.data),true)
  displayConnection()
  if(recovering)refresh(true)
 }
}
async function readState(force){
 if(force||live||(!state&&!previewPoll)||!leaseSupported)return api('state',null,true)
 try{
  const s=await api('presence',{},true)
  leased=true
  return s
 }catch(err){
  if(err.status===401)throw err
  if(err.status===404||err.status===405)leaseSupported=false
  return api('state',null,true)
 }
}
async function refresh(force=false){
 const seq=transport,pending=uncertain
 if(readJob){
  if(!force)return readJob
  await readJob
  if(seq!==transport||!token)return
  if(readJob)return readJob
 }
 clearTimeout(checkTimer)
 readJob=(async()=>{
  try{
   const s=await readState(force||!!uncertain)
   if(seq!==transport)return
   if(s.me!==me){expired();return}
   if(live&&state&&(s.version>state.version||!s.online.includes(me)))retryStream()
   update(s,true)
   offline=false
   if(pending&&pending===uncertain){
    tip(state.version===uncertain.version?'尚未看到此次变更，请核对后手动提交':'订单已更新，请核对最新状态。未自动重发')
    uncertain=null
   }
   displayConnection()
   return true
  }catch(err){
   if(seq!==transport)return
   if(err.status===401){expired();return}
   offline=true
   if(live)retryStream()
   displayConnection()
  }finally{
   if(seq===transport){readJob=null;scheduleRead()}
  }
 })()
 return readJob
}
async function reconnect(){
 if(!state)return token?login():status()
 banner('正在重新连接并核对订单…')
 if(await refresh(true)&&!live){
  if(previewPoll)await refresh()
  else connectStream()
 }
}
async function send(type,props={}){
 if(busy||!state)return
 if(offline||uncertain)return reconnect()
 busy=true
 const seq=transport,version=state.version
 activity(type)
 try{
  const result=await api('action',{version,type,...props},true)
  if(seq===transport)update(result)
 }catch(err){
  if(seq!==transport)return
  if(err.status===401)return expired()
  if(!err.status){
   uncertain={version}
   displayConnection()
   await refresh(true)
  }else{
   if(err.status===409)await refresh(true)
   tip(err.message)
  }
 }finally{
  busy=false;activity()
 }
}
function logout(){
 stopTransport();uncertain=null;streamAttempt=0;leaseSupported=true;banner()
 token='';sessionStorage.removeItem(key)
 state=undefined;drawer='';edit=false;typed='';switcher='';choices={}
 for(const d of document.querySelectorAll('dialog')){d.close();if(d.id!=='largeMap')d.innerHTML=''}
 for(const id of ['chatTop','explain','stream','dock','mapPanel'])$(id).innerHTML=''
 gate()
}
async function login(){
 if(busy)return
 busy=true
 try{
  if(!token){
   const result=await api('login',{site:site.site,as:site.as})
   if(result.me!==me)throw new Error('身份不匹配，请重试')
   token=result.token;sessionStorage.setItem(key,token)
  }
  if(!await refresh(!previewPoll))return
  clearInterval(pollId);$('landing').innerHTML=''
  document.body.className=site.site
  $('station').hidden=false
  $('stream').scrollTop=$('stream').scrollHeight
  if(!previewPoll){
   banner();connection(false,'正在连接')
   connectStream()
  }
 }catch(err){tip(err.message)}finally{busy=false}
}
function openAll(){
 let count=0
 for(const p of sites){
  const w=window.open('/'+p.site,'tuntun-'+p.site)
  if(w){w.opener=null;count++}
 }
 if(count<3)tip('浏览器限制了弹窗，请点下方各站分别打开。')
}
function example(i){
 if(state.task&&state.task.status!=='draft')return tip('本单已发出，请点「新委托」另发一单')
 switcher='rewrite';typed=samples[i][1];render();$('text').focus()
}
document.addEventListener('click',ev=>{
 const b=ev.target.closest('button[data-a]')
 if(!b)return
 const {a,id}=b.dataset
 if(a==='reconnect')return reconnect()
 if(busy&&!['owner','helper','json','people','close','locate','zoomMap','profile'].includes(a))return
 switch(a){
  case 'owner':return choose('blue')
  case 'helper':return choose('helper')
  case 'newOrder':return choose('blue','')
  case 'openAll':return openAll()
  case 'locate':mapId=id;return refreshMap()
  case 'zoomMap':return zoomMap()
  case 'login':return login()
  case 'logout':return logout()
  case 'config':$('modelBox').hidden=!$('modelBox').hidden;return
  case 'rules':return saveModel({clear:true})
  case 'close':return b.closest('dialog').close()
  case 'reset':return askReset()
  case 'clear':return send('reset')
  case 'json':case 'people':return showDrawer(a)
  case 'profile':return showDrawer('people',id)
  case 'quick':return send('parse',{text:samples[0][1]})
  case 'retryParse':return send('parse',{text:state.task.raw})
  case 'sample':return example(id)
  case 'rewrite':typed=state.task.raw;switcher='rewrite';render();$('text').focus();return
  case 'edit':edit=true;break
  case 'cancel':edit=false;switcher='';break
  case 'decline':case 'accept':return send(a,{id})
  case 'deliver':case 'receive':return send(a)
  case 'approve':return send(a,{role:id})
  case 'rejectRevision':return send('rejectRevision',{role:'helper'})
  case 'star':{
   const box=b.parentElement
   const stars=Number(id.slice(-1))
   choices[id.slice(0,-1)]=stars
   Array.from(box.children).forEach((el,i)=>el.classList.toggle('lit',i<stars))
   return
  }
  case 'rate':{
   const stars=choices[id]
   if(!stars)return tip('请先选择星级')
   return send(a,{role:id,stars})
  }
 }
 render()
})
document.addEventListener('submit',ev=>{
 ev.preventDefault()
 const form=ev.target, data=Object.fromEntries(new FormData(form))
 if(form.id==='modelForm')return saveModel(data)
 if(form.id==='compose'){
  if(!data.text.trim())return tip('先告诉'+site.name+'你想请人做什么吧')
  return send('parse',data)
 }
 data.fee=Number(data.fee)
 if(form.id==='offer')return send('offer',{id:me,...data})
 if(form.id==='edit')return send(edit?'revise':'publish',data)
})
document.addEventListener('keydown',ev=>{
 if(ev.target.id==='text'&&ev.key==='Enter'&&!ev.shiftKey&&!ev.isComposing){ev.preventDefault();$('compose').requestSubmit()}
})
document.addEventListener('input',ev=>{if(ev.target.id==='text')typed=ev.target.value;if(ev.target.form?.id==='offer')offerEdited=true})
$('drawer').onclose=()=>drawer=''
$('drawer').onclick=ev=>{if(ev.clientX<$('drawer').getBoundingClientRect().left)$('drawer').close()}
window.addEventListener('pagehide',stopTransport)
window.addEventListener('online',()=>{if(token&&state)reconnect()})
window.addEventListener('pageshow',ev=>{if(ev.persisted&&token)login()})
if(site){
 document.title=site.owner+' · '+site.name+'站 | 豚豚搭把手'
 gate()
 if(token)login()
}else portal()
