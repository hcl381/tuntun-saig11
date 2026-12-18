let site,me,mine=true,role='blue',accounts=[],clockOffset=0,session='',pollTimer,reading=false,failed=false,signing=false
const authKey='tuntun.campus.session',campusKey='tuntun.campus.name'
phase.picked='配送中'
phase.reconfirm='待双方确认'
const now=()=>Date.now()+clockOffset
const bj=t=>new Date(t+28800000).toISOString().slice(0,16)
const localTime=value=>Date.parse(value+':00+08:00')
const brief=t=>Number.isFinite(t)?bj(t).replace('T',' ').slice(5):''
const configured=m=>m?.provider==='saig'?'赛方模型 '+e(m.model)+' · 只填写虚构信息':'校园互助 · 只填写虚构信息'
function availabilityLabel(id){
 if(!state.online.includes(id))return '离线'
 return ({busy:'忙碌',paused:'暂停接单',available:'空闲'})[state.availability?.[id]]||'在线'
}
function online(ids){
 const label=availabilityLabel(me)
 const till=state.availability?.[me]==='busy'&&state.preferences.busyUntil?`至 ${brief(state.preferences.busyUntil).slice(-5)}`:''
 const html=`<button type="button" data-a="status" class="availability ${e(state.availability?.[me])}">${label}${till} ${ic('right',13)}</button><span>${ids.length} 人在线</span>`
 if($('presence').innerHTML!==html)$('presence').innerHTML=html
}
function connection(warn=''){
 failed=!!warn
 $('recovery').hidden=!warn
 $('recoveryText').textContent=warn
 $('sync').textContent=workspace?(workspace.campus==='MAIN'?'默认校园':'校园 '+workspace.campus)+' · '+(warn?'等待重新连接':'同步正常'):'校园互助站'
 $('sync').classList.toggle('ok',!warn)
}
async function api(path,body,token=session,keepalive=false){
 const headers={}
 if(token)headers.Authorization='Bearer '+token
 if(body)headers['Content-Type']='application/json'
 let res,data
 try{
  res=await fetch('/api/'+path,{method:body?'POST':'GET',headers,body:body?JSON.stringify(body):undefined,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(['preferences/parse','action','presence'].includes(path)?54000:12000),keepalive})
  data=await res.json()
 }catch{throw Error('暂时无法连接服务，请稍后重试')}
 if(!res.ok)throw Object.assign(Error(data.error||'服务请求失败，请重试'),{status:res.status})
 return data
}
function updateSingle(s){
 const old=state
 if(s.version<old.version)return
 state=s
 online(s.online)
 if(s.version===old.version){
  if(JSON.stringify([s.online,s.availability,s.task?.match])!==JSON.stringify([old.online,old.availability,old.task?.match]))refreshMap()
  if(s.pending!==old.pending)explain()
  if(s.task){
   if(JSON.stringify([s.task.risks,s.task.alternatives,s.task.questions])!==JSON.stringify([old.task.risks,old.task.alternatives,old.task.questions])){
    const box=$('dock').querySelector('[data-risks]')
    if(box)box.outerHTML=taskRisk(s.task)
    const alt=$('dock').querySelector('[data-alternatives]')
    if(alt)alt.textContent=s.task.alternatives?.join(' ')||alt.textContent
    if(s.task.status==='draft')$('stream').innerHTML=stream(s.task)
   }
  }
  return
 }
 const same=old.task?.status===s.task?.status&&old.task?.rev===s.task?.rev
 const form=$('offer')||$('counter')
 const keep=same&&($('edit')||form&&pendingProposal(s.task,form)===pendingProposal(old.task,form))
 if(!same){edit=false;offerEdited=false;switcher='';typed=''}
 if($('confirm').open)$('confirm').close()
 if(!keep&&switcher.startsWith('counter:'))switcher=''
 render(!!keep)
}
function apply(s,token){
 if(token!==session||s.me!==me||!Array.isArray(s.orders))return
 if(workspace&&(s.revision<workspace.revision||s.preferencesVersion<workspace.preferencesVersion||
   s.revision===workspace.revision&&s.preferencesVersion===workspace.preferencesVersion&&s.serverNow<workspace.serverNow))return
 clockOffset=(s.serverNow||Date.now())-Date.now()
 if(!site){
  const account=s.people.find(p=>p.id===me)
  if(!account)throw Error('未找到当前身份，请重新登录')
  site={...account,job:account.name}
  document.body.className='campusApp '+(me==='agent2'?'mint':me==='agent3'?'peach':'blue')
  $('logo').innerHTML=pet(site.color,true)
  $('landing').innerHTML=''
  $('station').hidden=false
  document.title=site.owner+' · '+site.name+' | 豚豚搭把手'
 }
 update(s,true)
 connection()
}
function expire(){
 session=''
 sessionStorage.removeItem(authKey)
 location.reload()
}
async function refresh(force=false){
 if(!session||reading&&!force)return
 const token=session
 clearTimeout(pollTimer)
 reading=true
 try{
  let s
  try{s=await api('presence',{},token)}
  catch(err){if(err.status===401||err.status===410)throw err;s=await api('state',null,token)}
  apply(s,token)
 }catch(err){
  if(token!==session)return
  if(err.status===401||err.status===410)return expire()
  connection('同步中断，正在自动重连。已有操作不会自动重发。')
 }finally{
  reading=false
  if(token===session){clearTimeout(pollTimer);pollTimer=setTimeout(refresh,3000)}
 }
}
async function write(path,data){
 const token=session
 if(failed){await refresh(true);throw Error('请核对最新状态后再提交')}
 try{
  const result=await api(path,data,token)
  apply(result,token)
  return result
 }catch(err){
  if(token!==session)return
  if(err.status===401||err.status===410)return expire()
  if(err.status===409||!err.status||err.status>=500){
   try{apply(await api('state',null,token),token)}
   catch{connection('提交结果待核对，正在重连。不会自动重发。')}
  }
  if(!err.status)throw Error('未能确认提交结果，请核对最新状态。不会自动重发。')
  throw err
 }
}
function send(type,props={}){
 return submitOrder(type,props,action=>write('action',action))
}
function fillAccount(id){
 const a=accounts.find(x=>x.id===id)
 if(!a)return
 $('accountPick').value=id
 const fields=$('loginForm').elements
 fields.studentId.value=a.studentId
 fields.password.value=a.password
 for(const b of document.querySelectorAll('[data-a=fillAccount]'))b.setAttribute('aria-pressed',String(b.dataset.id===id))
 $('loginError').textContent=''
}
async function landing(){
 $('logo').innerHTML=pet('#1675ef',true)
 document.body.className='entry'
 connection()
 $('links').innerHTML='<span class="entryTag">虚拟校园体验</span>'
 $('landing').innerHTML='<div class="loadLogin">正在打开校园互助站…</div>'
 let status
 try{status=await api('status',undefined,'')}
 catch(err){
  $('landing').innerHTML='<div class="loadLogin">'+e(err.message)+button('reload','重新加载','','line')+'</div>'
  return
 }
 accounts=status.accounts
 const first=['blue','agent2','agent3'].map(id=>accounts.find(a=>a.id===id)).filter(Boolean)
 const card=a=>{
  const p=status.people.find(x=>x.id===a.id)
  return button('fillAccount',avatar(p)+`<b>${e(a.owner)}</b><small>${e(a.name)}</small>`,a.id,'entryPerson')
 }
 $('landing').innerHTML=`<div class="loginGrid">
 <section class="intro"><div class="introText"><strong>校园互助站</strong><h1>同学之间，搭把手。</h1>
 <p>带份饭、取个件，告诉你的豚豚。<br>看看谁能顺路帮忙，再一起确认约定。</p></div>${campus}</section>
 <form class="panel loginCard" id="loginForm" autocomplete="off">
 <h2>登录校园</h2><p>选一位虚拟同学，自动填入体验学号和密码。</p>
 <div class="entryProfiles">${first.map(card).join('')}</div>
 <label class="field" for="accountPick">全部体验账号 · ${accounts.length} 位</label>
 <select id="accountPick">${accounts.map(a=>`<option value="${e(a.id)}">${e(a.owner)} · ${e(a.name)}　${e(a.studentId)}</option>`).join('')}</select>
 <div class="creds"><label>虚拟学号<input name="studentId" required maxlength="48" autocomplete="off"></label>
 <label>体验密码<input name="password" required maxlength="80" type="password" autocomplete="new-password"></label></div>
 <label class="field">校园码 <small>选填，留空加入默认校园</small><input name="campus" maxlength="32" placeholder="与同伴使用相同的校园码" value="${e(sessionStorage.getItem(campusKey)||'')}"></label>
 <div id="loginError" role="alert"></div>
 <button class="primary" type="submit" data-a="login">进入校园 ${ic('arrow')}</button>
 <p class="entryTip">多人体验可在不同标签页分别登录。请勿输入真实账号。</p></form></div>`
 $('accountPick').onchange=()=>fillAccount($('accountPick').value)
 fillAccount(first[0]?.id)
}
async function login(form){
 if(signing)return
 signing=true
 const b=form.querySelector('[type=submit]')
 b.disabled=true;b.textContent='正在登录…'
 $('loginError').textContent=''
 try{
  const data=Object.fromEntries(new FormData(form))
  data.campus=data.campus.trim()
  const result=await api('login',data,'')
  me=result.me;session=result.token
  sessionStorage.setItem(campusKey,data.campus)
  sessionStorage.setItem(authKey,JSON.stringify({me,token:session}))
  await refresh(true)
 }catch(err){if($('loginError'))$('loginError').textContent=err.message}
 finally{signing=false;b.disabled=false;b.textContent='进入校园'}
}
async function logout(){
 if(!session)return
 const token=session
 session=''
 clearTimeout(pollTimer)
 try{await api('logout',{},token)}catch{await api('presence',{leave:true},token,true).catch(()=>{})}
 expire()
}
async function boot(){
 let credentials
 try{credentials=JSON.parse(sessionStorage.getItem(authKey))}catch{}
 if(credentials?.token){
  me=credentials.me;session=credentials.token
  $('logo').innerHTML=pet('#1675ef',true)
  $('landing').innerHTML='<div class="loadLogin">正在恢复你的校园…</div>'
  await refresh()
 }else await landing()
}
window.addEventListener('pagehide',()=>{
 clearTimeout(pollTimer)
 if(session)void api('presence',{leave:true},session,true).catch(()=>{})
})
window.addEventListener('pageshow',ev=>{if(ev.persisted&&session)refresh(true)})
window.addEventListener('online',()=>refresh(true))
$('drawer').onclose=()=>drawer=''
$('drawer').onclick=ev=>{if(ev.clientX<$('drawer').getBoundingClientRect().left)$('drawer').close()}
