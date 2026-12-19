// Positions are percentages in the same virtual campus used by the recommendation service.
const campusBase=`<svg class="baseMap" viewBox="0 0 800 600" preserveAspectRatio="none" aria-hidden="true">
<defs>
 <pattern id="grass" patternUnits="userSpaceOnUse" width="39" height="39"><path d="m5 8 3 3 2-3m16 20 2 2 2-3" fill="none" stroke="#81c4a4" opacity=".38" stroke-width="1.5"/></pattern>
 <g id="grove"><ellipse rx="15" ry="5" cy="9" fill="#8bc999" opacity=".4"/><circle r="10" fill="#70c69a"/><circle r="8" cx="-2" cy="-4" fill="#98dfaa"/><circle r="7" cx="11" cy="4" fill="#62bd96"/></g>
 <g id="hall"><rect x="-40" y="-19" width="82" height="49" rx="5" fill="#9bc7b7" opacity=".4"/><rect x="-43" y="-19" width="86" height="43" rx="4" fill="#f8e4bf"/><path d="M-48-5h96L39-25H-39Z" fill="#ffac68"/><path d="M-40-22h80" stroke="#ffe4bb" stroke-width="3"/><path d="M-36 7h72" stroke="#93afc9" stroke-width="10" stroke-dasharray="8 5"/></g>
 <g id="dorm"><rect x="-42" y="-17" width="86" height="42" rx="5" fill="#90bfba" opacity=".38"/><rect x="-42" y="-20" width="84" height="38" rx="3" fill="#d2e1fa"/><path d="M-44-10h88L39-23H-39Z" fill="#80a9dc"/><path d="M-34 1h69m-69 11h69" stroke="#82a3c7" stroke-width="6" stroke-dasharray="7 5"/></g>
 <g id="library"><rect x="-51" y="-19" width="102" height="49" rx="6" fill="#aec9b5"/><path d="M-46-12h92v40h-92z" fill="#fff6de"/><path d="M-54-9h108L0-39Z" fill="#719dc8"/><circle cy="-22" r="7" fill="white"/><path d="M-36 8H37" stroke="#efce95" stroke-width="32" stroke-dasharray="8 8"/><path d="M-52 26H52" stroke="#e9b980" stroke-width="6"/></g>
</defs>
<path fill="#d9f0d9" d="M0 0h800v600H0z"/><path fill="url(#grass)" d="M0 0h800v600H0z"/>
<path d="M-15 78Q117 0 239 34T475 40T808 5V-10H-15Z" fill="#a3e0ed"/>
<path d="M-18 303Q100 288 180 320T342 333T536 323T831 324" stroke="#bce7f1" stroke-width="33" fill="none"/>
<g fill="none" stroke="white" stroke-width="13" stroke-linejoin="round">
 <path d="M-10 184H810M-10 419H810M-10 503H810M-10 78H810M225-5V604M565-5V604M59 38V605M731 0V605M398 77V603"/>
 <path d="M57 274H730M60 371H730" stroke-width="9"/>
 <path d="M303 183 398 270 505 183M303 371 398 270 505 371"/>
</g>
<g fill="none" stroke="#ecc688" stroke-width="2.3" stroke-dasharray="10 6"><path d="M0 419H810M-10 184H810M398 78V599M565 8V599M225 8V599"/></g>
<g transform="translate(298 123)"><rect x="-50" y="-36" width="100" height="72" rx="36" fill="#f5bfa0"/><rect x="-39" y="-26" width="78" height="52" rx="25" fill="#91d3a4" stroke="white" stroke-width="3"/><path d="M-25-17h50v34h-50zM0-17v34" stroke="white" fill="none"/><circle r="7" stroke="white" fill="none"/></g>
<g transform="translate(481 132)"><path d="M-52-30H52V30H-52Z" fill="#a2dac0"/><path d="M-46-24H46V24H-46ZM0-24V24" fill="none" stroke="white" stroke-width="2"/><circle r="12" stroke="white" fill="none" stroke-width="2"/></g>
${[[27,50],[93,29],[202,47],[246,97],[92,184],[156,228],[200,269],[271,250],[318,304],[365,374],[477,247],[503,275],[503,390],[613,48],[747,74],[767,154],[630,237],[764,250],[645,362],[41,375],[94,402],[184,386],[198,475],[266,462],[363,434],[439,442],[605,481],[689,448],[758,490],[97,544],[253,563],[362,556],[455,554],[602,543],[704,567],[763,566]].map(([x,y])=>`<use href="#grove" x="${x}" y="${y}"/>`).join('')}
</svg>`
let mapId='',mapTask=''
function mapHtml(){
 const t=state.task,match=t?.match,rows=match?.rows||[],places=state.landmarks||[]
 if(!places.length)return '<div class="noMap">正在获取校园位置…</div>'
 const active=new Set(state.online)
 const current=t?.candidates||[]
 const pick=rows.find(r=>{
  if(!active.has(r.id)||r.blocked)return false
  if(t.status==='draft')return state.model?.provider==='saig'||r.id!=='agent1'||match.category==='还书'
  return t.status==='matching'&&['pending','offered'].includes(current.find(c=>c.id===r.id)?.status)
 })
 const preferred=t?.helper||pick?.id
 const scope=[t?.id,t?.rev,t?.helper,preferred].join('/')
 if(scope!==mapTask){mapTask=scope;mapId=''}
 const selected=person(mapId||preferred||me)
 const row=rows.find(r=>r.id===selected.id)
 const pos=p=>`left:${p.x}%;top:${p.y}%`
 const pickup=match?.pickup, drop=match?.dropoff
 // 只画路网实际返回的折线，不用地标之间的直线充当步行路线。
 const walking=row?.distanceSource==='campus'&&Array.isArray(row.path)&&row.path.length>1
   &&row.path.every(p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isFinite(x)&&x>=0&&x<=100))
   &&Number.isFinite(row.distance)&&Number.isFinite(row.duration)
 const route=walking?row.path.map(([x,y])=>`${x*8},${y*6}`).join(' '):''
 const isSelf=selected.id===me
 const nearest=places.map(p=>({...p,d:Math.hypot(p.x-selected.x,p.y-selected.y)})).sort((a,b)=>a.d-b.d)[0]
 const placeText=isSelf?(e(nearest.name)+'附近'):(selected.building?('常在区域 · '+e(selected.building)):'常在区域 · 位置未公开')
 const distance=walking?'虚拟校内步行约 '+Math.round(row.distance)+' 米 · '+Math.max(1,Math.ceil(row.duration/60))+' 分钟':
   !workspace&&Number.isFinite(row?.distance)?'直线约 '+row.distance+' 米':''
 const label=selected.id===t?.helper?(t.status==='reconfirm'?'待双方确认':'已接单'):mine&&selected.id===pick?.id&&!t?.helper?'推荐':''
 const description=label?label+' · ':''
 const why=label==='推荐'?(row.skilled?'擅长'+match.category+'，':'')+'先看需求，再比路程 · ':''
 const ownStatus=state.availability?availabilityLabel(selected.id):active.has(selected.id)?'在线':'离线'
 const shape=place=>place.name==='图书馆'?'library':/栋/.test(place.name)?'dorm':'hall'
 const landmarks=places.map(p=>`<use href="#${shape(p)}" x="${p.x*8}" y="${p.y*6}"/>`).join('')
 return `<div class="mapTitle"><h2>${ic('pin',19)}校园地图 <small>${state.people.length} 人 · ${active.size} 在线</small></h2>${state.availability&&!$('largeMap').open?button('settings',ic('user',16)+'我的豚豚','','setPet'):''}${button('zoomMap',$('largeMap').open?'收起':'放大','','subtle')}</div>
 <div class="mapSpace">${campusBase}<svg class="baseMap" viewBox="0 0 800 600" preserveAspectRatio="none" aria-hidden="true">${landmarks}
 ${route?`<polyline points="${route}" fill="none" stroke="#fff" stroke-width="9" stroke-linejoin="round"/><polyline points="${route}" fill="none" stroke="#1579e9" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="9 7"/>`:''}</svg>
 ${places.map(p=>{
  const pickAt=p.id===pickup?.id, deliverAt=p.id===drop?.id
  return `<span style="${pos(p)}" class="placeMark ${pickAt?'take':''} ${deliverAt?'give':''}">${pickAt?'取':''}${deliverAt?'送':''}${e(p.name)}</span>`
 }).join('')}
 ${state.people.map(p=>`<button type="button" title="${e(p.owner)} · ${e(p.name)}${state.availability?' · '+availabilityLabel(p.id):''}" aria-pressed="${p.id===selected.id}" data-a="locate" data-id="${e(p.id)}" class="marker ${e(state.availability?.[p.id])} ${active.has(p.id)?'here':''} ${p.id===preferred?'best':''}" style="${pos(p)}">${e(p.owner)}</button>`).join('')}
 </div>
 <div class="mapDetail"><div>${avatar(selected)}<b>${e(selected.owner)}</b><span>${ownStatus} · ${placeText}</span><strong>${description}${e(selected.skills?.join('、'))}</strong></div>
 <p>${distance?`<b class="walkEstimate">${e(distance)}</b>`:''}${e(why)}${row?e(row.reason):'点选同学，查看常在区域和擅长的任务。'}${row&&!distance?(pickup&&drop?' · 暂无可用路线':' · 取送点未齐，不画路线'):''}</p></div>`
}
function refreshMap(){
 if(state)$('mapPanel').innerHTML=mapHtml()
}
function zoomMap(){
 const dialog=$('largeMap')
 if(dialog.open)return dialog.close()
 dialog.append($('mapPanel'))
 dialog.showModal();refreshMap()
}
document.getElementById('largeMap').onclose=()=>{
 $('mapHost').append($('mapPanel'))
 refreshMap()
}
