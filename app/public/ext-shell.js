// 豚豚搭把手 · 增量外壳（遵守 02-界面约束.md）
// 只做三件事：1) 页脚右侧挂“评审演示”抽屉入口；2) 为 ext-12/ext-15 提供无侵入挂载钩子；
// 3) 不改 11 题核心交互与视觉布局。
(function(){
 'use strict'
 const plugins=[]
 let creditLink=location.hash==='#14'
 function openCreditLink(){
  if(creditLink&&session&&state?.people&&window.TuntunCredit){
   creditLink=false
   openDemoDrawer('14')
  }
 }
 window.addEventListener('hashchange',()=>{creditLink=location.hash==='#14';openCreditLink()})
 const siteMode=window.TUNTUN_SITE_MODE||'all'
 let activeDemoTab=siteMode==='12'?'12':siteMode==='15'?'15':'15'
 let customDrawer=null

 function register(plugin){
  plugins.push(plugin)
 }

 // 1. 页脚右侧加入“评审演示”按钮（02-界面约束 §6）
 function mountFooterDemo(){
  const footer=document.querySelector('footer')
  if(!footer||footer.querySelector('[data-a="demoDrawer"]'))return
  const right=footer.lastElementChild
  if(!right)return
  const wrap=document.createElement('span')
  wrap.className='peerActions'
  wrap.innerHTML='<span>虚拟数据 · 虚拟积分 · AI 辅助创作</span><button type="button" class="demoLink" data-a="demoDrawer">'+ic('eye',14)+'评审演示</button>'
  right.replaceWith(wrap)
 }

 // 打开评审演示抽屉或扩展自定义抽屉（复用 #drawer）
 function openDemoDrawer(tab){
  if(tab)activeDemoTab=tab
  const d=$('drawer')
  if(!d)return
  drawer='ext-demo'
  customDrawer={kind:'demo',tab:activeDemoTab}
  const available=plugins.filter(p=>typeof p.renderDemo==='function')
  if(!available.length){
   d.innerHTML='<div class="head"><h2 id="drawerTitle">评审演示</h2>'+button('close',ic('close')+'<span class="sr">关闭</span>')+'</div><div class="drawerbody"><p class="extMuted">当前为第 11 题基线模式。</p></div>'
   if(!d.open)d.showModal()
   return
  }
  const current=available.find(p=>p.id===activeDemoTab)||available[0]
  activeDemoTab=current.id
  const tabsHtml=available.length>1
   ?'<div class="roundTabs">'+available.map(p=>'<button type="button" data-a="demoTab" data-id="'+e(p.id)+'" aria-pressed="'+String(p.id===current.id)+'">'+e(p.tabLabel||p.title)+'</button>').join('')+'</div>'
   :''
  const bodyHtml=current.renderDemo()
  d.innerHTML='<div class="head"><h2 id="drawerTitle">评审演示 · '+e(current.title)+'</h2>'+button('close',ic('close')+'<span class="sr">关闭</span>')+'</div>'
   +'<div class="drawerbody">'+tabsHtml+'<div id="extDemoBody">'+bodyHtml+'</div><div class="extFootNote">虚拟数据 · 虚拟积分 · 不使用任何真实学生信息</div></div>'
  if(!d.open)d.showModal()
  if(typeof current.afterDemoMount==='function')current.afterDemoMount(d.querySelector('#extDemoBody'))
 }

 function openCustomDrawer(title,html,afterMount,key='ext-custom'){
  const d=$('drawer')
  if(!d)return
  drawer=key
  customDrawer={kind:key,title}
  d.innerHTML='<div class="head"><h2 id="drawerTitle">'+e(title)+'</h2>'+button('close',ic('close')+'<span class="sr">关闭</span>')+'</div><div class="drawerbody" id="extCustomBody">'+html+'</div>'
  if(!d.open)d.showModal()
  if(typeof afterMount==='function')afterMount(d.querySelector('#extCustomBody'))
 }

 // 2. 包装 11 题原有渲染函数，保持 11 行为完整
 function installHooks(){
  mountFooterDemo()

  if(typeof window.settings==='function'&&!window.settings._extWrapped){
   const origSettings=window.settings
   window.settings=function(...args){
    const ret=origSettings.apply(this,args)
    const body=$('prefs')?.querySelector('.prefsBody')
    if(body){
     for(const p of plugins){
      if(typeof p.onPrefsOpen==='function')p.onPrefsOpen(body)
     }
    }
    return ret
   }
   window.settings._extWrapped=true
  }

  if(typeof window.showDrawer==='function'&&!window.showDrawer._extWrapped){
   const origShowDrawer=window.showDrawer
   window.showDrawer=function(type,id){
    if(type==='ext-demo'){
     if($('drawer')?.open&&customDrawer?.kind==='demo')return
     return openDemoDrawer(activeDemoTab)
    }
    if(typeof type==='string'&&type.startsWith('ext-')){
     for(const p of plugins){
      if(typeof p.onCustomDrawerRefresh==='function'&&p.onCustomDrawerRefresh(type,id))return
     }
     return
    }
    const keep=type==='people'&&!id&&drawer==='people'&&$('drawer')?.open
    const top=keep?$('drawer').querySelector('.drawerbody')?.scrollTop:null
    const ret=origShowDrawer.apply(this,arguments)
    const body=$('drawer')?.querySelector('.drawerbody')
    if(body&&type==='people'){
     for(const p of plugins){
      if(typeof p.onPeopleDrawer==='function')p.onPeopleDrawer(body,id)
     }
     if(top!=null)body.scrollTop=top
     if(id)$('person-'+id)?.scrollIntoView({block:'center'})
    }
    return ret
   }
   window.showDrawer._extWrapped=true
  }

  if(typeof window.render==='function'&&!window.render._extWrapped){
   const origRender=window.render
   window.render=function(...args){
    const ret=origRender.apply(this,args)
    for(const p of plugins){
     if(typeof p.onRender==='function')p.onRender()
    }
    openCreditLink()
    return ret
   }
   window.render._extWrapped=true
  }

  if(typeof window.refreshMap==='function'&&!window.refreshMap._extWrapped){
   const origRefreshMap=window.refreshMap
   window.refreshMap=function(...args){
    const ret=origRefreshMap.apply(this,args)
    for(const p of plugins){
     if(typeof p.onMapRefresh==='function')p.onMapRefresh($('mapPanel'))
    }
    return ret
   }
   window.refreshMap._extWrapped=true
  }

  if(typeof window.apply==='function'&&!window.apply._extWrapped){
   const origApply=window.apply
   window.apply=function(s,token){
    const ret=origApply.apply(this,arguments)
    for(const p of plugins){
     if(typeof p.onStateApply==='function')p.onStateApply(s)
    }
    return ret
   }
   window.apply._extWrapped=true
  }
 }

 document.addEventListener('click',ev=>{
  const b=ev.target.closest('button[data-a]')
  if(!b)return
  const {a,id}=b.dataset
  if(a==='demoDrawer'){
   ev.stopPropagation()
   if(!session){tip('请先登录一位虚拟同学再打开评审演示');return}
   return openDemoDrawer(activeDemoTab)
  }
  if(a==='demoTab'){
   ev.stopPropagation()
   return openDemoDrawer(id)
  }
  for(const p of plugins){
   if(typeof p.onClick==='function'&&p.onClick(a,id,b,ev)===true){
    ev.stopPropagation()
    return
   }
  }
 },true)

 document.addEventListener('submit',ev=>{
  for(const p of plugins){
   if(typeof p.onSubmit==='function'&&p.onSubmit(ev)===true){
    ev.preventDefault()
    ev.stopPropagation()
    return
   }
  }
 },true)

 window.TuntunExt={
  siteMode,
  register,
  openDemoDrawer,
  openCustomDrawer,
  getState:()=>({state,workspace,site,me,session,mine})
 }

 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',installHooks)
 else installHooks()
})()
