const weekdays={daily:'每天',weekday:'工作日',weekend:'周末'}
const skills=['带饭','快递','打印','还书','其他']
const availabilityNames={available:'空闲',busy:'忙碌',paused:'暂停接单'}
const options=(dictionary,value)=>Object.entries(dictionary).map(([key,name])=>`<option value="${e(key)}" ${String(value)===key?'selected':''}>${e(name)}</option>`).join('')
const closeButton=()=>button('close',ic('close')+'<span class="sr">关闭</span>')
function setStatus(){
 const d=$('statusPicker')
 d.innerHTML=`<div class="miniHead"><h2 id="statusTitle">接单状态</h2>${closeButton()}</div>
 <p>忙碌时暂不接收新邀请，到期自动恢复空闲。</p>
 <div class="statusChoices">${Object.entries({available:'空闲',busy30:'忙 30 分钟',busy60:'忙 60 分钟',paused:'暂停接单'}).map(([k,v])=>button('availability',v,k,'line')).join('')}</div>
 <form id="customBusy"><label>自定恢复时间 · 北京时间<input id="busyUntil" name="until" type="datetime-local" value="${bj(now()+7200000)}" required></label><button class="primary">设为忙碌</button></form>`
 d.showModal()
}
async function saveStatus(key,value){
 const status=key.startsWith('busy')?'busy':key
 const busyUntil=status==='busy'?value??now()+parseInt(key.slice(4),10)*60000:null
 if(status==='busy'&&(!Number.isFinite(busyUntil)||busyUntil<=now()))return tip('请选择未来的恢复时间')
 const d=$('statusPicker')
 if(d.hasAttribute('aria-busy'))return
 d.setAttribute('aria-busy','true')
 try{
  await write('preferences',{preferences:{...state.preferences,status,busyUntil},preferencesVersion:state.preferencesVersion})
  d.close();tip('接单状态已更新')
 }catch(err){tip(err.message)}finally{d.removeAttribute('aria-busy')}
}
function scheduleRow(kind,slot={}){
 const regular=kind==='slots'
 const available=slot.available??false
 return `<div class="slotLine ${regular?'':'exception'}">
 ${regular?`<select aria-label="重复周期" name="days">${options(weekdays,slot.days||'daily')}</select>`:`<input type="date" aria-label="例外日期" name="date" value="${e(slot.date||bj(now()).slice(0,10))}" required>
 <select name="available" aria-label="是否可接单">${options({false:'不接单',true:'可接单'},available)}</select>`}
 <input type="time" required name="start" aria-label="开始时间" value="${e(slot.start||'12:00')}"><span>至</span><input type="time" required name="end" aria-label="结束时间" value="${e(slot.end||'13:00')}">
 ${button('removeSlot',ic('close',15)+'<span class="sr">移除</span>')}</div>`
}
function prefFields(p){
 return `<div class="prefSection">
 <div class="prefTitle">接单状态 <small>北京时间</small></div>
 <div class="inlineFields"><select name="status" aria-label="接单状态">${options(availabilityNames,p.status)}</select>
 <input name="busyUntil" type="datetime-local" aria-label="忙碌至" value="${bj(p.busyUntil||now()+3600000)}" ${p.status==='busy'?'required':'hidden'}></div>
 </div>
 ${['slots','exceptions'].map((k,i)=>`<div class="prefSection"><div class="prefTitle">${i?'临时例外':'常用空闲时段'} ${button('addSlot',i?'＋ 添加例外':'＋ 添加时段',k,'subtle')}</div>
 <div id="${k}">${(p[k]||[]).map(row=>scheduleRow(k,row)).join('')}</div></div>`).join('')}
 <div class="prefSection"><div class="prefTitle">擅长的事</div><div class="skills">${skills.map(skill=>`<label><input type="checkbox" name="skills" value="${skill}" ${p.skills?.includes(skill)?'checked':''}>${skill}</label>`).join('')}</div></div>
 <div class="prefSection limits">${[['maxDistance','最远距离（米）',5000],['minFee','最低积分',50],['maxOrders','同时接单（笔）',12]].map(([k,label,max])=>`<label>${label}<input name="${k}" type="number" required min="1" max="${max}" step="1" value="${e(p[k])}"></label>`).join('')}</div>
 <label class="prefSection">其他偏好<textarea name="note" rows="2" maxlength="120" placeholder="例如，不方便带汤水">${e(p.note)}</textarea></label>`
}
function settings(text=''){
 const d=$('prefs')
 d.innerHTML=`<div class="miniHead"><h2 id="prefsTitle">${avatar(site)} 我的豚豚 · ${e(site.name)}</h2>${closeButton()}</div>
 <form id="prefsForm" data-version="${state.preferencesVersion}">
 <div class="prefsBody">
 <div class="prefChat"><div class="prefTitle">${ic('chat',17)} 用一句话调整偏好</div>
 <p>按已保存的偏好预览，可继续补充。确认后再保存。</p>
 <div id="prefTurns"></div>
 <textarea id="prefsText" rows="2" maxlength="600" placeholder="例如，工作日午休能带饭，今天下午两点到五点不接单。">${e(text)}</textarea>
 <div class="previewRow"><span>仅用虚构信息</span>${button('previewPreferences',ic('bolt',15)+'预览修改','','line')}</div>
 <div id="prefPreview" aria-live="polite"></div></div>
 <div id="prefFields">${prefFields(state.preferences)}</div>
 <p class="prefNote">通常优先匹配擅长的事和常用时段。明确不接单的例外时段、距离和接单上限会限制邀请。正式报价须满足最低积分。豚豚只给建议，接不接由你决定。</p></div>
 <div class="prefActions">${button('close','暂不设置')}<button class="primary" data-a="savePreferences" type="submit">确认保存</button></div></form>`
 d.showModal()
 if(text)$('prefsText').focus()
}
function getPreferences(){
 const form=$('prefsForm'),f=form.elements
 const group=kind=>Array.from($(kind).children,row=>{
  const value=k=>row.querySelector('[name="'+k+'"]').value
  const start=value('start'),end=value('end')
  if(start>=end)throw Error('结束时间须晚于开始时间，请分开填写跨天时段')
  return kind==='slots'?{days:value('days'),start,end}:{date:value('date'),available:value('available')==='true',start,end}
 })
 const status=f.status.value
 const busyUntil=status==='busy'?localTime(f.busyUntil.value):null
 if(status==='busy'&&(!Number.isFinite(busyUntil)||busyUntil<=now()))throw Error('请选择未来的恢复时间')
 return {status,busyUntil,slots:group('slots'),exceptions:group('exceptions'),skills:new FormData(form).getAll('skills'),
  maxDistance:Number(f.maxDistance.value),minFee:Number(f.minFee.value),maxOrders:Number(f.maxOrders.value),note:f.note.value.trim()}
}
async function previewPreferences(){
 const form=$('prefsForm'),text=$('prefsText').value.trim(),result=$('prefPreview')
 if(!text)return tip('先告诉豚豚想改什么')
 if(form.hasAttribute('aria-busy'))return
 const history=Array.from($('prefTurns').children,el=>el.dataset.text)
 const request=[...history,text].join('。')
 if(request.length>600)return tip('本次补充后超出 600 字，请先核对保存再继续')
 result.textContent='赛方模型正在整理偏好…'
 form.setAttribute('aria-busy','true')
 try{
  const response=await api('preferences/parse',{text:request})
  if(!form.isConnected||!$('prefs').open)return
  $('prefTurns').insertAdjacentHTML('beforeend',`<div data-text="${e(text)}"><p>${e(text)}</p><b>${e(site.name)} · ${e(response.summary)}</b></div>`)
  $('prefTurns').scrollTop=$('prefTurns').scrollHeight
  $('prefsText').value=''
  $('prefsText').placeholder='继续补充，例如周末也可接快递'
  form.querySelector('[data-a=previewPreferences]').textContent='补充预览'
  const fields=prefFields(response.preferences)
  $('prefFields').innerHTML=fields
  result.innerHTML=`<b>预览 · 尚未保存</b> <small>${e(response.trace?.detail)}</small>`
 }catch(err){result.textContent=err.message+'，也可直接修改下方设置。'}
 finally{form.removeAttribute('aria-busy')}
}
async function savePreferences(){
 const form=$('prefsForm')
 if(form.hasAttribute('aria-busy'))return
 form.setAttribute('aria-busy','true')
 try{
  const preferences=getPreferences()
  await write('preferences',{preferences,preferencesVersion:Number(form.dataset.version)})
  if(!form.isConnected)return
  form.dataset.version=state.preferencesVersion
  if(form.dataset.privacyDirty){
   $('privacyTab').click()
   return tip('接单偏好已保存，隐私边界尚未保存')
  }
  if(!form.closest('[hidden]'))$('prefs').close()
  tip('已保存你的接单偏好')
 }catch(err){tip(err.message)}
 finally{form.removeAttribute('aria-busy')}
}
document.addEventListener('change',ev=>{
 if(ev.target.form?.id==='prefsForm'&&ev.target.name==='status'){
  const control=ev.target.form.elements.busyUntil
  control.hidden=ev.target.value!=='busy'
  control.required=!control.hidden
 }
})
