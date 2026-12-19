const ownCandidate=t=>t?.candidates?.find(c=>c.id===me)
const remaining=t=>{
 const n=t-now()
 if(n<=0)return '已到时'
 const min=Math.ceil(n/60000)
 return min<60?`剩 ${min} 分钟`:`剩 ${Math.floor(min/60)} 小时 ${min%60} 分钟`
}
function when(t){
 if(!t)return ''
 const start=t.earliestAt, end=t.deadlineAt
 if(!Number.isFinite(start)&&!Number.isFinite(end))return ''
 return `<div class="when">${ic('clock',14)}北京时间 ${start?'最早 '+brief(start):''}${start&&end?' 至 ':''}${end?brief(end)+(start?'':' 前')+' <b data-until="'+end+'">'+remaining(end)+'</b>':''}</div>`
}
function terms(t){
 return `<div class="terms">${e(t.item)} · ${e(t.place)} · ${e(t.deadline)} · <b>${e(t.fee)} 积分</b></div>${when(t)}`
}
function risk(t){
 const flags=[...new Set([...(t.risks||[]),...(t.warnings||[])])]
 return flags.length?`<div class="risk">${ic('shield',15)} ${flags.map(e).join(' · ')}</div>`:''
}
const taskRisk=t=>'<div data-risks>'+risk(t)+'</div>'
const draftTurns=new Map()
function conversation(t,reply){
 const history=draftTurns.get(t.id)||[]
 const next={version:state.version,raw:t.raw,reply}
 if(history.at(-1)?.version===next.version)history.pop()
 history.push(next)
 draftTurns.set(t.id,history.slice(-8))
 return history.map(turn=>humanText(turn)+bubble(me,turn.reply)).join('')
}
function compose(){
 return `<form id="compose"><textarea id="text" aria-label="互助需求" name="text" maxlength="600" placeholder="说说你的需求，时间、地点和积分都可以用自己的话说" required>${e(typed)}</textarea>
 <div class="under">${button('prefsChat',ic('chat',15)+'和豚豚聊接单偏好','','softLink')}<button class="primary" type="submit">${ic('send',17)}发送</button></div></form>`
}
function welcome(){
 return `<div class="welcome">${avatar(site)}<h1>嗨，${e(site.owner)}，今天需要搭把手吗？</h1>
 <p>告诉我需求，我会整理好任务卡。<br>等你核对并授权后，我再联系同学。</p>
 ${button('quick',`<strong>试一试</strong><span>${samples[0][1]}</span>${ic('arrow',19)}`,'','quick')}</div>`
}
function stream(t){
 if(!t)return mine?welcome():`<div class="welcome">${avatar(site)}<h1>还没有收到委托</h1><p>其他同学发来邀请时，这里会自动更新。</p>${button('settings','告诉豚豚你的接单偏好','','line')}</div>`
 if(t.status==='draft'){
  const ready=[t.item,t.deadline,t.place,t.fee].every(Boolean)
  const ask=state.inference?.parse?.source==='manual'?'模型未能生成任务卡，可重试或手填。':
    t.questions?.length?t.questions.join(' '):ready?'整理好啦！还想改什么？也可以直接编辑任务卡，核对后授权。':'还缺一些信息，告诉我时间、地点、内容和积分，或直接手填吧。'
  return conversation(t,ask)
 }
 return (mine?humanText(t)+bubble(me,'已收到你的授权。'+(t.candidates.length?'我们正在核对约定。':'我会继续留意合适的同学。')):'')+
 state.messages.filter(m=>!mine||!['REQUEST','CLOSE'].includes(m.type)||m.type==='REQUEST'&&m.rev>1).map(m=>{
  const from=person(m.from),to=person(m.to)
  const route=` · ${e(from.owner)} → ${e(to.owner)} · 第 ${m.rev} 版`
  return bubble(m.from,displayMessage(m),route+(m.trace?' · '+traceLabel(m.trace):''))
 }).join('')
}
function termFields(t,readonly=false){
 return `<div class="grid">${[['item','任务内容',120,'请填写委托事项'],['place','交接地点',50,'例如 三栋楼下'],['deadline','约定时间',40,'例如 40 分钟内'],['fee','积分（1–50）',2,'1–50']].map(([k,label,len,ph])=>`<label class="${k}">${label}<input required name="${k}" value="${e(t[k])}" placeholder="${ph}" ${readonly&&k==='item'?'readonly':''} ${k==='fee'?'type="number" min="1" max="50" step="1"':'maxlength="'+len+'"'}></label>`).join('')}</div>`
}
function reasonField(){
 return '<input class="reason" name="reason" aria-label="协商理由" maxlength="100" placeholder="说明一下理由（可选）">'
}
function editor(t){
 const retry=!edit&&state.inference?.parse?.source==='manual'
 return (!edit?`<form id="followup"><input name="text" aria-label="补充需求" maxlength="600" required placeholder="补充或更正，例如，改到四栋，20 分钟内"><button class="line">${ic('chat',14)}继续补充</button></form>`:'')+
 `<form id="edit"><h3>${edit?'提出新约定':'核对任务卡，再授权'+e(site.name)+'发出'}</h3>
 ${termFields(t)}${edit?reasonField():when(t)+taskRisk(t)}
 <div class="actions">${edit?button('cancel','取消'):button('rewrite',ic('edit',16)+'重新描述')}${retry?button('retryParse','重试识别','','line'):''}<button type="submit" class="primary">${edit?'提交新约定':'授权发出'}${ic('arrow',17)}</button></div></form>`
}
function changeSummary(old,t){
 if(!old)return ''
 const diff=['item','place','deadline','fee'].filter(k=>old[k]!==t[k]&&old[k]!=null)
 return diff.length?`<p class="diff">变更前后　${diff.map(k=>e(old[k])+' → <b>'+e(t[k])+(k==='fee'?' 积分':'')+'</b>').join(' · ')}</p>`:''
}
function proposal(t,c){
 const p=c.proposal||t
 return `<div class="proposal">${terms(p)}${c.proposal?changeSummary(c.previous||t,p):''}${p.reason?`<p>理由 · ${e(p.reason)}</p>`:''}${risk(p)}</div>`
}
function negotiate(t,c,helper){
 const p=c.proposal||t
 const proposed=helper&&!c.proposal?c.suggestedFee??c.fee??t.fee:p.fee
 const floor=state.preferences?.minFee||1
 const fee=helper?Math.max(floor,proposed):proposed
 const heading=helper?sender(t)+(c.proposal?'发来新条件':t.rematching?'重新询问第 '+t.rev+' 版约定':'想请你帮忙'):'与'+e(person(c.id).owner)+'继续协商'
 return `<form id="${helper?'offer':'counter'}" data-id="${e(c.id)}">
 <h3>${heading} <small>对方提出 ${p.fee} 积分</small></h3>
 ${c.proposal?changeSummary(c.previous||t,p):''}${p.reason?`<p>对方理由 · ${e(p.reason)}</p>`:''}
 ${helper?`<p id="helperAdvice">${helperAdvice(c)}${proposed<floor?` 已按你的最低积分预填 ${floor} 分。`:''}</p>`:''}
 ${termFields({...p,fee})}${reasonField()}${when(p)}${taskRisk(t)}
 <div class="actions">${helper?button('decline','婉拒',me,'line'):button('cancel','取消')}<button type="submit" class="primary">${helper?'提交报价':'发出新条件'}${ic('arrow',16)}</button></div>
 </form>`
}
function matching(t){
 if(!mine){
  const c=ownCandidate(t)
  if(c?.status==='pending')return negotiate(t,c,true)
  if(c?.status==='offered')return `<h3>已提交报价 · 等待${sender(t)}回复</h3>${proposal(t,c)}`
  return `<h3>${e(c?.reason||'本轮询问已结束')}</h3>`
 }
 const available=t.candidates.filter(c=>['pending','offered'].includes(c.status))
 const counter=available.find(c=>c.status==='offered'&&switcher==='counter:'+c.id)
 if(counter)return negotiate(t,counter,false)
 const msg=[...state.messages].reverse().find(m=>m.type==='DECLINE'&&m.payload?.reason==='revision'&&m.rev===t.rev)
 const title=t.rematching?(msg?msg.from===me?'你已婉拒这版约定，':e(person(msg.from).owner)+'已拒绝改约，':'委托已更新，')+(available.length?'已重新询问'+available.map(c=>e(person(c.id).owner)).join('、'):'正在寻找下一位'):
   available.some(c=>c.status==='offered')?'核对报价，选择同学':available.length?'已发出委托 · 等待同学答复':'暂时没有合适的同学'
 return `<div class="lineTitle"><h3>${title}</h3>${button('edit','修改委托','','subtle')}</div>${terms(t)}${taskRisk(t)}
 ${!available.length?`<p data-alternatives>${e(t.alternatives?.join(' ')||'可修改时间、交接地点或预算。有合适的同学上线时会自动询问。')}</p>`:''}
 ${available.sort((a,b)=>Number(b.status==='offered')-Number(a.status==='offered')).map(c=>{
  const offered=c.status==='offered'
  return `<div class="offerCard"><div class="candidate">${who(c.id)}<span>${e(person(c.id).owner)}</span>
  <span class="fee">${offered?e(c.proposal?.fee??c.fee)+' 积分':c.proposal?'已发新条件':c.fee==null?'待报价':'建议 '+c.fee+' 积分'}</span>
  <span class="waiting">${offered?'已报价':'待回复'}</span></div>
  ${offered?proposal(t,c)+`<div class="actions">${button('decline','婉拒报价',c.id)}${button('counter','继续协商',c.id,'line')}${button('accept','选择此方案',c.id,'primary')}</div>`:''}</div>`
 }).join('')}`
}
function work(t){
 if(!t||switcher==='rewrite')return mine?compose():`<h3>正在等候同学的邀请</h3><p>你可以随时切回「找人帮忙」，收到新委托时会有未读提醒。</p>`
 if(t.status==='closed'){
  const m=[...state.messages].reverse().find(x=>x.type==='DECLINE'&&(x.from===me||x.to===me))
  const title=m?.from===ownerOf(t)?sender(t)+'已婉拒你的报价':m?.from===me?'你已拒绝接单':'本次委托已结束'
  return `<h3>${title}</h3><p>你不再参与这笔委托，后续无需操作。</p>`
 }
 if(t.status==='draft'||edit)return editor(t)
 if(t.status==='matching')return matching(t)
 const other=mine?e(person(t.helper).owner):sender(t)
 if(t.status==='rating'||t.status==='done'){
  const rated=t.ratings[role]
  return `<h3>${t.status==='done'?'互助完成，谢谢彼此的帮忙！':rated?'已评价，等待'+other:'给'+other+'打个分吧'}</h3>
  <div class="rate">我评 ${other}<div class="stars">${[1,2,3,4,5].map(n=>rated?`<span class="${n<=rated?'lit':''}">${ic('star')}</span>`:button('star',ic('star'),role+n,choices[role]>=n?'lit':'')).join('')}</div>
  ${rated?'已评价':button('rate','提交评价',role,'line')}</div>`+(mine&&t.status==='done'?button('newOrder','再发一单','','primary'):'')
 }
 if(t.status==='reconfirm'){
  const p=t.proposal
  return `<h3>双方确认第 ${t.rev} 版约定</h3>${terms(t)}${changeSummary(t.previous,t)}
   ${p?.reason?`<p>理由 · ${e(p.reason)}</p>`:''}${taskRisk(t)}
   ${!mine&&p?.by!==me&&ownCandidate(t)?.recommendation?`<p>${helperAdvice(ownCandidate(t))}</p>`:''}
   <div class="approval">${sender(t)} ${t.approvals.blue?'已确认':'待确认'}　·　${e(person(t.helper).owner)} ${t.approvals.helper?'已确认':'待确认'}</div>
   <div class="actions">${!t.approvals[role]?button(mine?'decline':'rejectRevision',mine?'换位帮手':'拒绝接单',t.helper):''}${button('edit','继续协商','','line')}${t.approvals[role]?'等待'+other:button('approve','确认第 '+t.rev+' 版',role,'primary')}</div>`
 }
 if(t.status==='delivered')return `<h3>${mine?other+' 已送达':'已送达，等待'+other+'收货'} · ${brief(t.deliveredAt)}</h3>${terms(t)}
 <div class="actions">${mine?button('receive','我已收到','','primary'):''}</div>`
 const picked=t.status==='picked'
 return `<h3>已和 ${other} 达成约定</h3>${terms(t)}${taskRisk(t)}
 ${t.delay?`<p>延误通知 · ${e(brief(t.delayedAt))}　${e(t.delay)}</p>`:''}
 <div class="steps"><b>已确认</b><span class="${picked?'ok':''}">已取货</span><span>送达</span><span>签收</span></div>
 ${!mine?`<form id="delayForm"><input name="text" maxlength="100" required aria-label="延误说明" placeholder="有情况？告诉对方原因和预计时间"><button class="line">通知延误</button></form>`:''}
 <div class="actions">${!picked?button('edit',ic('edit',15)+'修改约定'):''}${mine?'等待'+other+(picked?'送达':'取货'):picked?button('deliver','确认送达','','primary'):button('pickup','已取货','','primary')}</div>`
}
document.addEventListener('click',ev=>{
 const b=ev.target.closest('button[data-a]')
 if(!b)return
 const {a,id}=b.dataset
 if(a==='reload')return landing()
 if(a==='login'||a==='savePreferences')return
 if(a==='fillAccount')return fillAccount(id)
 if(a==='reconnect')return refresh(true)
 if(a==='close')return b.closest('dialog').close()
 if(a==='status')return setStatus()
 if(a==='availability')return saveStatus(id)
 if(a==='settings'||a==='prefsChat')return settings(a==='prefsChat'?$('text')?.value||'':'')
 if(a==='previewPreferences')return previewPreferences()
 if(a==='addSlot'){
  if($(id).children.length>=(id==='slots'?12:24))return tip('已达到可设置的时段上限')
  return $(id).insertAdjacentHTML('beforeend',scheduleRow(id))
 }
 if(a==='removeSlot')return b.closest('.slotLine').remove()
 if(busy&&!['owner','helper','json','people','locate','zoomMap','profile'].includes(a))return
 switch(a){
  case 'owner':return choose('blue')
  case 'helper':return choose('helper')
  case 'newOrder':return choose('blue','')
  case 'locate':mapId=id;return refreshMap()
  case 'zoomMap':return zoomMap()
  case 'logout':return logout()
  case 'reset':return askReset()
  case 'clear':return send('reset')
  case 'json':case 'people':return showDrawer(a)
  case 'profile':return showDrawer('people',id)
  case 'quick':return send('parse',{text:samples[0][1]})
  case 'retryParse':return send('parse',{text:state.task.raw})
  case 'rewrite':typed=state.task.raw;switcher='rewrite';render();$('text').focus();return
  case 'edit':edit=true;break
  case 'counter':switcher='counter:'+id;break
  case 'cancel':edit=false;switcher='';break
  case 'decline':case 'accept':return send(a,{id})
  case 'pickup':case 'deliver':case 'receive':return send(a)
  case 'approve':return send(a,{role:id})
  case 'rejectRevision':return send(a,{role:'helper'})
  case 'star':{
   const stars=Number(id.slice(-1))
   choices[role]=stars
   Array.from(b.parentElement.children).forEach((el,i)=>el.classList.toggle('lit',i<stars))
   return
  }
  case 'rate':{
   if(!choices[role])return tip('请选择星级')
   return send(a,{role:id,stars:choices[role]})
  }
 }
 render()
})
document.addEventListener('submit',ev=>{
 ev.preventDefault()
 const form=ev.target,data=Object.fromEntries(new FormData(form))
 if(form.id==='loginForm')return login(form)
 if(form.id==='prefsForm')return savePreferences()
 if(form.id==='customBusy')return saveStatus('busy',localTime(data.until))
 if(form.id==='delayForm')return send('delay',data)
 if(form.id==='compose')return send('parse',data)
 if(form.id==='followup'){
  const previous=Object.fromEntries(new FormData($('edit')))
  previous.fee=previous.fee?Number(previous.fee):null
  return send('parse',{...data,previous})
 }
 data.fee=Number(data.fee)
 if(form.id==='offer'&&data.fee<state.preferences.minFee)return tip('当前最低积分为 '+state.preferences.minFee+' 分。可提高报价，或先在「我的豚豚」修改偏好。')
 if(form.id==='offer'||form.id==='counter')return send(form.id,{id:form.dataset.id,...data})
 if(form.id==='edit')return send(edit?'revise':'publish',data)
})
document.addEventListener('keydown',ev=>{
 if(ev.target.id==='text'&&ev.key==='Enter'&&!ev.shiftKey&&!ev.isComposing){ev.preventDefault();$('compose').requestSubmit()}
})
document.addEventListener('input',ev=>{
 if(ev.target.id==='text')typed=ev.target.value
 if(ev.target.form?.id==='offer')offerEdited=true
 if(ev.target.name==='deadline'){
  const clock=ev.target.form?.querySelector('.when')
  if(clock)clock.textContent='时间已修改，提交后请重新核对北京时间。'
 }
})
setInterval(()=>{for(const el of document.querySelectorAll('[data-until]'))el.textContent=remaining(Number(el.dataset.until))},15000)
boot()
