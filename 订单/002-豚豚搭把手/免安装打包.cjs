'use strict'
// 从 V3 生成独立演示。主文档运行唯一的 V3 引擎，各内嵌页只接收当前身份的快照。
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname,'../../成果/002-豚豚搭把手')
const web = process.argv[2]==='--web'
const dest=web?process.argv[3]:path.join(root,'00-免安装三人版.html')
if (web ? process.argv.length!==4 || !dest || !path.isAbsolute(dest) || !/\.html$/i.test(dest) || path.resolve(dest)===path.join(root,'00-免安装三人版.html') : process.argv.length!==2) throw Error('用法：免安装打包.cjs [--web /绝对路径/index.html]')
const read = file => fs.readFileSync(path.join(root,'三人版',file),'utf8')
const asset = file => read('public/'+file)
const moduleBody = file => '(function(module,require){\n'+read(file)+'\nreturn module.exports\n})'
const app = asset('app.js')
function part(from,to) {
  const start = app.indexOf(from), end = app.indexOf(to,start)
  if (start<0 || end<0) throw Error('请检查新版页面结构 '+from)
  return app.slice(start,end)
}
// 校园版每个浏览器标签页直接与同源 Worker 通信，复用单卡渲染、地图及消息回执。
if(web){
 const code=[
   asset('art.js'),asset('map.js'),
   part("'use strict'","const sites=["),
   part('function renderTop()', 'function compose()'),
   part('function humanText(', 'function terms('),
   part('let submitting=', 'function stream('),
   part('function render(keepForm=', 'function updateSingle('),
   asset('campus.js'),asset('preferences.js'),asset('negotiation.js')
 ].join('\n')
 const html=asset('index.html')
   .replace('三人互助站','校园互助站')
   .replace(/<link rel="stylesheet" href="\/([^"]+)">/g,(_,file)=>'<style>'+asset(file)+'</style>')
   .replace(/<script[^>]+src=[^>]*><\/script>/g,'')
   .replace('href="/" class="brand"', 'class="brand"')
   .replace('</head>',()=>'<style>'+asset('campus.css')+'</style></head>')
   .replace('</body>',()=>'<dialog id="prefs" aria-labelledby="prefsTitle"></dialog><dialog id="statusPicker" aria-labelledby="statusTitle"></dialog><script>'+code.replace(/<\/script/gi,'<\\/script')+'</script></body>')
 fs.writeFileSync(dest,html)
 console.log(dest,Buffer.byteLength(html),'bytes')
 return
}
const ui = [
  asset('art.js'),asset('map.js'),
  part("'use strict'","let site=sites.find"),
  'const site=JSON.parse(frameElement.dataset.profile),previewPoll=true',
  part('const me=site?.id','const key='),
  part("$('logo').innerHTML","function banner("),
  web?"function configured(){return '赛方模型 qwen4-max · 仅填写虚构信息'}":"function configured(){return '免安装演示 · 本地规则'}",
  "function logout(){parent.tuntunLogout(me)}",
  part('function renderTop()', '// One stream'),
  `function send(type,props={}){return submitOrder(type,props,submitAction)}`,
  part('function example(i)',"window.addEventListener('pagehide'")
    .replace(/.*(?:return reconnect\(|return openAll\(|return login\(|case 'config'|return saveModel\().*\n/g,''),
  `document.body.className=site.site
  $('station').hidden=false
  if(!parent.tuntunPopup){
   const brand=document.querySelector('.brand')
   brand.title='返回选择身份'
   brand.onclick=()=>parent.tuntunHome()
  }
  const submitAction=parent.attachStation(frameElement,(s,warning='')=>{
   if(s)update(s,true)
   $('recovery').hidden=!warning
   $('recoveryText').textContent=warning
   if(!warning&&s&&s.model?.provider==='saig')$('sync').textContent='房间同步正常'
  })
  document.querySelector('[data-a=reconnect]').onclick=()=>submitAction(null).catch(err=>tip(err.message))`
].join('\n')
if(/fetch\(|EventSource|sessionStorage|\/api\//.test(ui)) throw Error('离线页面含服务调用')
const template = asset('index.html')
  .replace(/<link rel="stylesheet" href="\/([^"]+)">/g,(_,file)=>'<style>'+asset(file)+'</style>')
  .replace(/<script[^>]+src=[^>]*><\/script>/g,'')
  .replace('href="/" class="brand"', 'class="brand"')
  .replace('正在连接',web?'正在同步房间':'本机同步 · 本地规则')
const sub = template.replace('</body>',()=>'<script>'+ui+'</script></body>')
const localSource = web?'':`
const parser=${moduleBody('parse.cjs')}({})
let uuid=0
const cryptoLocal={randomUUID:()=>globalThis.crypto?.randomUUID?.()??'offline-'+(++uuid)}
const trace={source:'rules',detail:'免安装版使用本地规则'}
const rules={
 status:()=>({configured:false,model:''}),
 parse:async raw=>({terms:parser.parse(raw),trace}),
 advise:async()=>({text:'',trace})
}
const engine=${moduleBody('engine.cjs')}({},id=>({'./parse.cjs':parser,'./llm.cjs':rules,'node:crypto':cryptoLocal})[id])
`
const script=`
'use strict'
const web=${web},roomClient=${web?roomClient.toString():'null'}
${localSource}
${asset('art.js')}
${part('const sites=[','let site=sites.find')}
const source=${JSON.stringify(sub)}
const styles=${JSON.stringify(template.match(/<style>[\s\S]*?<\/style>/g).join(''))}
;(${portal.toString()})().catch(err=>{
 const box=document.getElementById('landing')
 box.innerHTML='<section class="panel gateInfo"><h2>暂时无法进入互助站</h2><p></p><button class="primary">重试连接</button></section>'
 box.querySelector('p').textContent=err.message
 box.querySelector('button').onclick=()=>location.reload()
})
`

// 这一段由打包器原样嵌入主窗口。门户和独立窗口本身都不执行订单动作。
async function portal(){
 const $=id=>document.getElementById(id)
 const room=web?await roomClient():null
 const edition=web?'赛方模型 qwen4-max':'本地规则'
 const people=web?room.people:engine.snapshot(null).people
 const profiles=people.map(p=>sites.find(s=>s.id===p.id)||{
   ...p,site:'mint',as:p.id,job:p.name,brief:'发出自己的需求，也可接收同学的邀请'
 })
 const profile=key=>profiles.find(p=>p.id===key||(!p.as&&p.site===key))
 const keyOf=p=>p.as||p.site
 const artFor=p=>portrait.replace('#108afa',p.color).replace('xMidYMid slice','xMidYMid meet')
 const logged=new Set(), frames=new Map(), popups=new Map(), vacant=new Set()
 const copy=x=>JSON.parse(JSON.stringify(x))
 let activeId='',chosen='agent1'
 const live=p=>logged.has(p.id)
 const notify=message=>{
   const note=$('notice')
   note.textContent=message
   note.classList.add('show')
   setTimeout(()=>note.classList.remove('show'),4500)
 }
 const enterSite=async(p,ok,where)=>{
   const button=where?.querySelector('[data-a=login]')
   if(button)button.disabled=true
   try{
     if(web)await room.login(p)
     logged.add(p.id)
     sync()
     ok()
     return true
   }catch(err){
     if(button){button.disabled=false;button.textContent='重新登录';where.querySelector('small').textContent=err.message}
     else notify(err.message)
     return false
   }
 }
 function updatePresence(){
   const online=web?room.online:[...logged]
   $('presence').innerHTML=sites.map(p=>`<span class="present ${online.includes(p.id)?'live':''}">${p.owner} ${online.includes(p.id)?'在线':'离线'}</span>`).join('')
   if($('extraGo'))$('extraGo').textContent=logged.has(chosen)?'返回站点':'进入登录页'
   $('links').textContent=`${edition} · ${online.length} 人在线`
   document.querySelectorAll('[data-state]').forEach(el=>{
     el.textContent=logged.has(el.dataset.state)?'返回站点':'进入登录页'
   })
 }
 function push(view) {
   if(!view.listener||!logged.has(view.id)||view.win.closed)return
   if(web)return view.listener(room.states.get(view.id),room.warnings.get(view.id))
   const snap={...engine.snapshot(view.id),online:[...logged],model:rules.status()}
   view.listener(copy(snap))
 }
 function publish(){
   updatePresence()
   for(const view of [...frames.values(),...popups.values()])push(view)
   for(const view of vacant)if(!view.win.closed)view.refreshChoices()
 }
 function sync(){if(web)publish();else engine.presence([...logged],publish)}
 if(web)room.listen(publish)
 function mount(view){
   const p=profile(view.id),doc=view.win.document
   const frame=view.frame=doc.createElement('iframe')
   frame.id=keyOf(p)
   frame.dataset.site=p.site
   frame.dataset.profile=JSON.stringify(p)
   frame.title=p.owner+' · '+p.name+'站'
   frame.style.cssText='border:0;width:100%;height:100dvh;vertical-align:top'
   frame.srcdoc=source
   doc.body.append(frame)
 }
 function attach(view,frame,listener){
   if(!view||view.frame!==frame||!logged.has(view.id))throw Error('请先登录对应身份')
   view.listener=listener
   push(view)
   return action=>{
     if(!logged.has(view.id)||!frame.isConnected||view.win.closed)throw Error('请重新登录')
     if(!web&&!action)return
     return web?room.act(view.id,action):engine.act(copy(action),view.id,publish)
   }
 }
 window.attachStation=(frame,listener)=>attach(frames.get(JSON.parse(frame.dataset.profile).id),frame,listener)
 function mainFrame(p){
   if(!frames.has(p.id)){
     const view={id:p.id,win:window}
     frames.set(p.id,view)
     mount(view)
   }
   return frames.get(p.id).frame
 }
 function show(p){
   const frame=mainFrame(p)
   activeId=p.id
   $('start').hidden=true
   for(const view of frames.values())view.frame.hidden=view.frame!==frame
   frame.contentWindow?.resetPerspective?.()
   document.title=p.owner+' · '+p.name+'站 | 豚豚搭把手'
   window.scrollTo(0,0)
 }
 async function all(){
   const button=$('landing').querySelector('[data-a=openAll]')
   button.disabled=true
   button.textContent='正在登录…'
   try{
     if(web){
       const results=await Promise.allSettled(sites.map(p=>room.login(p)))
       results.forEach((r,i)=>{if(r.status==='fulfilled')logged.add(sites[i].id)})
       sync()
       const failure=results.find(r=>r.status==='rejected')
       if(failure)throw failure.reason
     }
     for(const p of sites)logged.add(p.id)
     sync()
     for(const p of sites)mainFrame(p)
     show(sites[0])
   }catch(err){notify(err.message);button.disabled=false;button.textContent='一键三人演示'}
 }
 function gate(p,where,confirm,back){
   where.innerHTML=`<section class="panel gateInfo ${p.site}">${artFor(p)}<h1>你好，<span>${p.owner}</span></h1>
    <p>我是${p.name}，你的校园互助豚豚。<br>${p.brief}。</p>
    <button data-a="login" class="primary">${ic('user')}以${p.owner}的身份登录</button>
    <small>虚拟演示身份 · ${p.job} · ${edition}</small>
    <button data-a="home" class="subtle" style="margin-top:10px">返回选择身份</button></section>`
   where.querySelector('[data-a=login]').onclick=confirm
   where.querySelector('[data-a=home]').onclick=back
 }
 function enter(p){
   if(live(p))return show(p)
   document.body.className=p.site+' gate'
   gate(p,$('landing'),()=>enterSite(p,()=>show(p),$('landing')),home)
 }
 function release(id){
   if(frames.has(id)||popups.get(id)?.frame)return
   if(logged.delete(id)&&web)room.leave(id)
 }
 function logout(id){
   frames.get(id)?.frame.remove()
   frames.delete(id)
   release(id)
   if(activeId===id)home()
   sync()
 }
 function openStation(p){
   if(!p)return
   const prev=popups.get(p.id)
   if(prev&&!prev.win.closed){
     if(live(p)&&!prev.frame)prev.launch()
     prev.win.focus()
     return
   }
   const win=window.open('about:blank','_blank')
   if(!win){
     if(live(p))show(p)
     else enter(p)
     const note=$('notice')
     note.textContent='浏览器限制了弹窗，已切换到当前窗口'
     note.classList.add('show');setTimeout(()=>note.classList.remove('show'),3500)
     return
   }
   const view={id:p.id,win}
   popups.set(p.id,view)
   const doc=win.document
   doc.open()
   doc.write(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${styles}</head><body class="gate ${p.site}"><div id="art"></div><div id="landing"></div></body></html>`)
   doc.close()
   doc.title=p.owner+' · '+edition+'（请保留主窗口）'
   doc.getElementById('art').innerHTML=$('art').innerHTML
   win.tuntunPopup=true
   win.attachStation=(frame,listener)=>attach(view,frame,listener)
   const landing=doc.getElementById('landing')
   const available=q=>!(room?.guest&&q.id==='blue')&&!popups.has(q.id)&&
     (q.id===view.previous||!logged.has(q.id)&&!room?.online.includes(q.id))
   const launch=view.launch=async()=>{
     if(view.pending||view.frame||!view.id)return
     const q=profile(view.id)
     const back=landing.querySelector('[data-a=home]')
     if(back)back.disabled=true
     view.pending=true
     const success=await enterSite(q,()=>{
       if(win.closed){release(q.id);sync();return}
       landing.hidden=true
       mount(view)
     },landing)
     view.pending=false
     if(win.closed||success)return
     if(back){back.disabled=false;return}
     const message=landing.querySelector('small')?.textContent
     popups.delete(q.id)
     view.id=null
     vacant.add(view)
     pick(q.id)
     if(message&&landing.querySelector('small'))landing.querySelector('small').textContent=message
   }
   // 保留弹窗本身；退出只解绑本窗的身份，不移除同房间其他页面和表单。
   function pick(preferred){
     const options=profiles.filter(available)
     const q=options.find(a=>a.id===preferred)||options[0]
     if(!q){landing.textContent='暂时没有可登录的同学，请稍后再试。';return}
     doc.body.className='gate '+q.site
     doc.title=q.owner+' · 登录 | 豚豚搭把手'
     gate(q,landing,()=>{
       if(!available(q)){pick(view.previous);return}
       vacant.delete(view)
       view.id=q.id
       popups.set(q.id,view)
       select.disabled=true
       doc.title=q.owner+' · '+edition+'（请保留主窗口）'
       launch()
     },()=>{})
     const label=doc.createElement('label')
     label.textContent='选择登录身份'
     const select=doc.createElement('select')
     select.id='identityPick'
     for(const a of options)select.add(new win.Option(a.owner+' · '+a.name,a.id))
     select.value=q.id
     select.onchange=()=>pick(select.value)
     label.append(select)
     landing.querySelector('[data-a=login]').before(label)
     landing.querySelector('[data-a=home]').remove()
   }
   view.refreshChoices=()=>{
     const select=landing.querySelector('#identityPick')
     if(!select||[...select.options].map(o=>o.value).join()!==profiles.filter(available).map(q=>q.id).join())
       pick(select?.value||view.previous)
   }
   function unbind(){
     const id=view.id
     if(view.pending||popups.get(id)!==view)return
     popups.delete(id)
     view.listener=null
     view.frame?.remove()
     view.frame=null
     view.previous=id
     view.id=null
     release(id)
     landing.hidden=false
     vacant.add(view)
     pick(id)
     sync()
   }
   win.tuntunLogout=unbind
   win.addEventListener('pagehide',()=>{
     vacant.delete(view)
     if(popups.get(view.id)!==view)return
     popups.delete(view.id)
     release(view.id)
     sync()
   },{once:true})
   if(live(p))launch()
   else gate(p,landing,launch,unbind)
 }
 window.tuntunHome=home
 window.tuntunCanSwitch=id=>logged.has(id)&&frames.has(id)
 window.tuntunSwitch=id=>{if(window.tuntunCanSwitch(id))show(profile(id))}
 window.tuntunLogout=logout
 window.addEventListener('pagehide',()=>{
   for(const view of [...popups.values(),...vacant])if(!view.win.closed)view.win.close()
 })
 function home(){
   activeId=''
   for(const view of frames.values())view.frame.hidden=true
   document.title=web?'豚豚搭把手 · 校园互助站':'豚豚搭把手 · 免安装三人版'
   document.body.className='portal'
   $('start').hidden=false
   $('landing').innerHTML=`<section class="hero"><div>
    <h1>${room?.guest?'加入同学的互助房间':'三位同学，一起搭把手'}</h1>
    <p>${room?.guest?'选择一个身份登录，既能发起委托，也能为同学帮忙。':'一键登录后，点左上角在线同学的名字切换身份。<br>三窗演示请依次点三张卡片的「独立打开」，保留此页。'}</p>
    <div class="entryActions" ${room?.guest?'hidden':''}>
    <button data-a="openAll" class="primary">${ic('group')}一键三人演示</button>
    ${web?'<button class="line" data-a="invite">复制邀请链接</button>':''}</div>
    </div>${campus}</section>
    <section class="stations ${room?.guest?'guests':''}">${sites.filter(p=>!room?.guest||p.id!=='blue').map(p=>`<article class="panel slot ${p.site}">
     <button class="pick" data-site="${p.site}">${artFor(p)}
     <div class="copy"><h2>${p.owner} <span>${p.job}</span></h2><p>${p.brief}</p>
     <div class="enter"><strong data-state="${p.id}"></strong>${ic('arrow',19)}</div></div></button>
     <button class="openSingle" data-pop="${p.site}" title="独立打开${p.owner}">独立打开 ↗</button>
     </article>`).join('')}</section>
    <div class="extra"><label for="extraId">其他同学</label><select id="extraId">${profiles.filter(p=>p.as).map(p=>`<option value="${p.id}">${p.owner} · ${p.name}</option>`).join('')}</select>
    <button id="extraGo" class="line">进入登录页</button></div>`
   updatePresence()
   if(!room?.guest)$('landing').querySelector('[data-a=openAll]').onclick=all
   if(web&&!room.guest)$('landing').querySelector('[data-a=invite]').onclick=async()=>{
     try{await navigator.clipboard.writeText(room.link);notify('邀请链接已复制，同伴可以选择身份登录')}
     catch{prompt('复制邀请链接，仅分享给参与本次演示的同学',room.link)}
   }
   for(const b of document.querySelectorAll('button[data-site]'))b.onclick=()=>enter(profile(b.dataset.site))
   for(const b of document.querySelectorAll('button[data-pop]'))b.onclick=()=>openStation(profile(b.dataset.pop))
   $('extraId').value=chosen
   $('extraId').onchange=()=>{chosen=$('extraId').value;$('extraGo').textContent=logged.has(chosen)?'返回站点':'进入登录页'}
   $('extraId').onchange()
   $('extraGo').onclick=()=>enter(profile(chosen))
   window.scrollTo(0,0)
 }
 $('logo').innerHTML=pet('#1675ef',true)
 $('brand').onclick=home
 home()
}
const html=`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-src 'self' about:; connect-src '${web?'self':'none'}'; img-src data:; form-action 'none'; base-uri 'none'">
<title>豚豚搭把手 · ${web?'校园互助站':'免安装三人版'}</title>
${template.match(/<style>[\s\S]*?<\/style>/g).join('')}
<style>
[hidden]{display:none!important}
#start .brand{cursor:pointer}
#start #links{color:#506d8a;font-size:13px}
#start .pick{display:block;width:100%;padding:0;text-align:left;white-space:normal}
#start .pick:hover{color:inherit;background:var(--soft)}
#start .openSingle{position:absolute;right:15px;top:12px;background:#fffffff2;color:#365579;box-shadow:0 1px 4px #173e7117;font-size:12px;padding:5px 10px}
#start .openSingle:hover{color:var(--blue);background:#fff}
#start .slot .enter{font-size:14px}
#start .gateInfo .primary{display:flex}
#start .hero p{max-width:425px}
#start .entryActions{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
#start .entryActions button{margin:0}
#start .entryActions .line{background:white}
@media(min-width:741px){#start .stations.guests{grid-template-columns:1fr 1fr}}
#start footer{gap:12px;flex-wrap:wrap}
#notice{z-index:9999}
@media(max-width:740px){#start .pick{display:flex;align-items:center}#start .pick .portrait{flex:0 0 35%;min-width:0}#start .openSingle{top:auto;right:9px;bottom:7px}#start .enter svg{display:none}#start .slot .copy{padding-bottom:12px}}
</style></head><body><div id="art"></div>
<div id="start"><header><div class="bar">
<button id="brand" class="brand"><div id="logo"></div><b>豚豚搭把手</b><span>校园互助站</span></button>
<div id="presence"></div><div id="links" class="links"></div>
</div></header><div id="landing"></div>
<footer>${web?'<span>委托交由赛方模型处理 · 仅限虚构数据与虚拟积分 · AI 辅助创作</span><span>房间自创建起 24 小时有效。请勿公开分享邀请链接。</span>':'<span>免安装版 · 虚拟身份 · 本地规则 · 虚拟积分</span><span>切换身份保留进度，刷新或关闭主窗口会清空本单。</span>'}</footer></div>
<div id="notice" role="status"></div>
<script>${script.replace(/<\/script/gi,'<\\/script')}</script></body></html>`
fs.writeFileSync(dest,html)
console.log(dest,Buffer.byteLength(html),'bytes')

// 只有主窗口持有房间凭据。子页仅取得该身份的快照与已绑定的提交函数。
async function roomClient(){
 const guest=location.hash.startsWith('#join=')
 const savedKey='tuntun.room.v1'
 async function api(name,data,token,leaving=false){
   const headers={}
   if(token)headers.Authorization='Bearer '+token
   if(data)headers['Content-Type']='application/json'
   let response,value
   try{
     response=await fetch('/api/'+name,{method:data?'POST':'GET',headers,
       body:data?JSON.stringify(data):undefined,cache:'no-store',credentials:'same-origin',redirect:'error',
       signal:AbortSignal.timeout(name==='action'||name==='presence'?52000:12000),keepalive:leaving})
     value=await response.json()
   }catch{throw Error('房间连接中断，请检查网络后重试')}
   if(!response.ok)throw Object.assign(Error(value.error||'房间服务暂时不可用'),{status:response.status})
   return value
 }
 let access
 if(guest){
   const match=location.hash.match(/^#join=([a-f0-9]{32})\.([a-f0-9]{64})$/)
   if(!match)throw Error('邀请链接不完整，请联系发起人重新分享')
   access={room:match[1],invite:match[2]}
 }else{
   try{access=JSON.parse(localStorage.getItem(savedKey))}catch{}
   if(!access?.master||!(access.expiresAt>Date.now())){
     access=await api('room',{})
     try{localStorage.setItem(savedKey,JSON.stringify(access))}catch{}
   }
 }
 const status=await api('status')
 const tokens=new Map(), signing=new Map(), states=new Map(), warnings=new Map(), reading=new Set(), timers=new Map()
 const link=location.origin+location.pathname+'#join='+access.room+'.'+access.invite
 let publish=()=>{},online=[]
 function sync(id,token,s){
   if(tokens.get(id)!==token||s.me!==id||s.revision<states.get(id)?.revision)return
   online=s.online
   states.set(id,s)
   warnings.delete(id)
   publish()
 }
 function plan(id,token){
   // 同一身份可能已经重新登录。旧心跳的 finally 不能取消新票据的定时器。
   if(tokens.get(id)!==token)return
   clearTimeout(timers.get(id))
   timers.set(id,setTimeout(()=>poll(id,token),3000))
 }
 async function poll(id,token){
   if(tokens.get(id)!==token||reading.has(token))return
   reading.add(token)
   try{
     const state=await api('presence',{},token)
     sync(id,token,state)
   }catch(err){
     if(tokens.get(id)!==token)return
     try{sync(id,token,await api('state',null,token))}
     catch{
       if(tokens.get(id)!==token)return
       warnings.set(id,[401,410].includes(err.status)?err.message:'房间同步中断，当前显示上次状态，正在重连。')
       publish()
     }
   }finally{reading.delete(token);plan(id,token)}
 }
 function login(p){
   // 入口卡和独立窗同时登录时，等首个身份快照真正可用后再共同挂载。
   if(signing.has(p.id))return signing.get(p.id)
   if(tokens.has(p.id)&&states.has(p.id))return Promise.resolve()
   const task=initialLogin(p).finally(()=>{if(signing.get(p.id)===task)signing.delete(p.id)})
   signing.set(p.id,task)
   return task
 }
 async function initialLogin(p){
   const {me,token}=await api('login',{room:access.room,key:access.master||access.invite,site:p.site,as:p.as})
   if(me!==p.id)throw Error('登录身份不符，请重试')
   tokens.set(me,token)
   try{
     let s
     try{s=await api('presence',{},token)}
     catch(err){
       if(tokens.get(me)!==token||err.status!==409)throw err
       s=await api('state',null,token)
     }
     if(tokens.get(me)!==token)throw Error('登录已变更，请重新登录')
     sync(me,token,s)
     plan(me,token)
   }catch(err){if(tokens.get(me)===token)tokens.delete(me);throw err}
 }
 async function read(id){
   const token=tokens.get(id)
   if(!token)return
   const s=await api('state',null,token)
   sync(id,token,s)
 }
 async function act(id,action){
   if(!action)return read(id)
   if(warnings.has(id)){await read(id);throw Error('状态已更新，请核对后再操作')}
   const token=tokens.get(id)
   if(!token)throw Error('请先登录')
   try{
     const s=await api('action',action,token)
     if(tokens.get(id)!==token)return
     sync(id,token,s)
     for(const other of tokens.keys())if(other!==id)void read(other).catch(()=>{})
   }catch(err){
     if(tokens.get(id)!==token)return
     try{await read(id)}catch{
       if(tokens.get(id)!==token)return
       warnings.set(id,'提交结果待核对，请恢复连接后查看最新进度。');publish()
     }
     if(tokens.get(id)!==token)return
     if(!err.status)throw Error('未能确认提交结果，请核对最新状态。不会自动重发。')
     throw err
   }
 }
 function leave(id){
   const token=tokens.get(id)
   tokens.delete(id)
   clearTimeout(timers.get(id));timers.delete(id)
   warnings.delete(id);states.delete(id)
   online=online.filter(x=>x!==id)
   if(token)void api('presence',{leave:true},token,true).catch(()=>{})
 }
 window.addEventListener('pagehide',ev=>{if(!ev.persisted)for(const id of tokens.keys())leave(id)})
 window.addEventListener('online',()=>{for(const [id,token] of tokens)poll(id,token)})
 return {guest,link,people:status.people,states,warnings,get online(){return online},login,leave,act,listen(cb){publish=cb}}
}
