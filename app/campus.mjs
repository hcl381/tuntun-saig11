// 体验学号和口令刻意公开，只用于选择虚拟身份。会话令牌单独生成，仅存其摘要。
// 24 个互不重叠、与真实宿舍楼栋无关的校园公共展示位（用于看他人时的地图标记）
const CAMPUS_DISPLAY_SLOTS=[
  [11,12],[26,11],[41,13],[56,11],[71,13],[86,12],
  [10,30],[33,28],[48,29],[63,28],[86,29],[22,35],
  [14,52],[31,48],[46,54],[64,48],[78,52],[90,54],
  [11,62],[27,61],[42,63],[57,61],[72,62],[87,63]
]
function campusViewPeople(profiles,viewerId,privacyMap={}){
  return profiles.map(({id,name,owner,personality,building,skills,color,x,y},i)=>{
    if(viewerId && id===viewerId){
      return {id,name,owner,personality,building,skills,color,x,y}
    }
    const priv=privacyMap[id]
    const publicBuilding=priv?.building==='yes'
    const slot=CAMPUS_DISPLAY_SLOTS[i%CAMPUS_DISPLAY_SLOTS.length]
    return {
      id,name,owner,personality,
      building:publicBuilding?building:'',
      skills,color,
      x:slot[0],
      y:slot[1]
    }
  })
}
export async function campus({request,env,data,catalog,reply,fail,hash,random,standInsDefault}){
  // 第 15 题「模拟同学」是校园级开关；第 11 题构建不传默认值，不建表也不读取。
  const hasStandIns=typeof standInsDefault==='boolean'
  const db=env.DB
  if(!db)fail(503,'校园数据库尚未就绪')
  const path=new URL(request.url).pathname
  const {people:profiles,landmarks}=catalog.snapshot(null)
  const people=campusViewPeople(profiles,null,{})
  const query=(sql,...params)=>params.length?db.prepare(sql).bind(...params):db.prepare(sql)
  const initialized=campus.initialized??=new WeakSet()
  if(!initialized.has(db)){
    const seed=people.flatMap(({id},i)=>[id,String(20260001+i),'TT'+String(260001+i)])
    await db.batch([
      query('CREATE TABLE IF NOT EXISTS tuntun6_accounts (actor TEXT PRIMARY KEY, student_id TEXT NOT NULL UNIQUE, demo_code TEXT NOT NULL)'),
      query('CREATE TABLE IF NOT EXISTS tuntun6_sessions (digest TEXT PRIMARY KEY, campus TEXT NOT NULL, actor TEXT NOT NULL, expires INTEGER NOT NULL, seen INTEGER NOT NULL)'),
      query('CREATE INDEX IF NOT EXISTS tuntun6_live ON tuntun6_sessions (campus,seen,expires)'),
      query('CREATE INDEX IF NOT EXISTS tuntun6_expiry ON tuntun6_sessions (expires)'),
      query('CREATE TABLE IF NOT EXISTS tuntun6_signing (campus TEXT NOT NULL, actor TEXT NOT NULL, nonce TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY (campus,actor))'),
      query('CREATE TABLE IF NOT EXISTS tuntun6_preferences (campus TEXT NOT NULL, actor TEXT NOT NULL, value TEXT NOT NULL, version INTEGER NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (campus,actor))'),
      query('INSERT OR IGNORE INTO tuntun6_accounts(actor,student_id,demo_code) VALUES '+people.map(()=>'(?,?,?)').join(','),...seed),
      ...(hasStandIns?[query('CREATE TABLE IF NOT EXISTS tuntun6_campus_settings (campus TEXT PRIMARY KEY, stand_ins INTEGER, updated INTEGER)')]:[])
    ])
    initialized.add(db)
  }
  const now=Date.now()
  const common={people,landmarks,transport:'poll',model:catalog.status()}
  if(path==='/api/status'){
    const rows=await query('SELECT actor,student_id,demo_code FROM tuntun6_accounts ORDER BY student_id').all()
    const accounts=rows.results.map(({actor:id,student_id:studentId,demo_code:password})=>{
      const {owner,name}=people.find(p=>p.id===id)
      return {id,studentId,password,owner,name}
    })
    return {response:reply({...common,accounts,serverNow:now,online:[],campus:'MAIN'})}
  }
  if(path==='/api/login'){
    const {studentId,password}=data
    if(typeof studentId!=='string'||typeof password!=='string'||!/^202600[0-9]{2}$/.test(studentId)||password.length>64)
      fail(401,'体验学号或密码不正确')
    if(data.campus!==undefined&&typeof data.campus!=='string')fail(400,'请输入有效的校园码')
    const code=(data.campus||'').normalize('NFKC').trim().toUpperCase()||'MAIN'
    if(!/^[A-Z0-9_\u4e00-\u9fff-]{1,32}$/.test(code))fail(400,'校园码支持 1 至 32 位中英文、数字、短横线和下划线')
    const account=await query('SELECT actor FROM tuntun6_accounts WHERE student_id=? AND demo_code=?',studentId,password).first()
    if(!account)fail(401,'体验学号或密码不正确')
    const token=random(),expiresAt=now+86400000
    await db.batch([
      query('DELETE FROM tuntun6_sessions WHERE expires<=?',now),
      query('INSERT INTO tuntun6_sessions(digest,campus,actor,expires,seen) VALUES (?,?,?,?,?)',await hash(token),code,account.actor,expiresAt,now)
    ])
    return {response:reply({token,me:account.actor,campus:code,expiresAt})}
  }
  const bearer=request.headers.get('authorization')?.match(/^Bearer ([0-9a-f]{64})$/)
  const unauthorized=()=>fail(401,'登录已失效，请重新登录')
  if(!bearer)unauthorized()
  const digest=await hash(bearer[1])
  const session=await query('SELECT campus,actor,expires,seen FROM tuntun6_sessions WHERE digest=? AND expires>?',digest,now).first()
  if(!session)unauthorized()
  const {actor:me,campus:code,expires:expiresAt}=session
  let signing
  async function verify(){
    if(!await query('SELECT 1 AS valid FROM tuntun6_sessions WHERE digest=? AND expires>?',digest,Date.now()).first())unauthorized()
    if(signing&&!await query('SELECT 1 AS valid FROM tuntun6_signing WHERE campus=? AND actor=? AND nonce=? AND expires>?',
      code,signing.actor,signing.nonce,Date.now()).first())fail(409,'本次确认已超时，请核对后重试')
  }
  // 不同订单的 ETag 不能互相保护。同一帮手锁定候选、确认或改偏好时先抢同一个短租约。
  async function withHelper(actor,run){
    const nonce=random(16),start=Date.now()
    const lock=await query('INSERT INTO tuntun6_signing(campus,actor,nonce,expires) VALUES (?,?,?,?) ON CONFLICT(campus,actor) DO UPDATE SET nonce=excluded.nonce,expires=excluded.expires WHERE expires<=?',
      code,actor,nonce,start+60000,start).run()
    if(!lock.meta.changes)fail(409,'该同学正在更新另一份约定或偏好，请核对后重试')
    signing={actor,nonce}
    try{
      const latest=await query('SELECT value FROM tuntun6_preferences WHERE campus=? AND actor=?',code,actor).first()
      if(latest)preferences[actor]=JSON.parse(latest.value)
      return await run()
    }finally{
      signing=null
      await query('DELETE FROM tuntun6_signing WHERE campus=? AND actor=? AND nonce=?',code,actor,nonce).run()
    }
  }
  if(path==='/api/logout'){
    await query('DELETE FROM tuntun6_sessions WHERE digest=?',digest).run()
    return {response:reply({ok:true})}
  }
  if(path==='/api/presence'){
    if(Object.keys(data).some(k=>k!=='leave')||('leave' in data&&typeof data.leave!=='boolean'))fail(400,'在线状态参数错误')
    if(data.leave||session.seen+15000<=now){
      const renewed=await query('UPDATE tuntun6_sessions SET seen=? WHERE digest=? AND expires>?',data.leave?0:now,digest,now).run()
      if(!renewed.meta.changes)unauthorized()
    }
  }
  if(hasStandIns&&path==='/api/campus-settings'){
    if(Object.keys(data).some(k=>k!=='standIns')||typeof data.standIns!=='boolean')fail(400,'请提交模拟同学开关的开或关')
    await query('INSERT INTO tuntun6_campus_settings(campus,stand_ins,updated) VALUES (?,?,?) ON CONFLICT(campus) DO UPDATE SET stand_ins=excluded.stand_ins,updated=excluded.updated',
      code,data.standIns?1:0,now).run()
    return {response:reply({standIns:data.standIns,campus:code})}
  }
  const [settings,active,campusRow]=await db.batch([
    query('SELECT actor,value,version FROM tuntun6_preferences WHERE campus=?',code),
    query('SELECT DISTINCT actor FROM tuntun6_sessions WHERE campus=? AND seen>? AND expires>? ORDER BY actor',code,now-45000,now),
    ...(hasStandIns?[query('SELECT stand_ins FROM tuntun6_campus_settings WHERE campus=?',code)]:[])
  ])
  const standIns=hasStandIns?(campusRow.results[0]?Boolean(campusRow.results[0].stand_ins):standInsDefault):undefined
  const online=active.results.map(row=>row.actor)
  const preferences=Object.fromEntries(people.map(p=>[p.id,catalog.defaultPreferences(p.id)]))
  let preferencesVersion=0
  for(const row of settings.results){
    preferences[row.actor]=JSON.parse(row.value)
    if(row.actor===me)preferencesVersion=row.version
  }
  if(path==='/api/preferences/parse'){
    if(typeof data.text!=='string'||!data.text.trim()||data.text.length>600)fail(400,'请填写 1 至 600 字虚构偏好')
    const parsed=await catalog.parsePreferences(data.text.trim(),me,preferences[me])
    await verify()
    return {response:reply({preferences:catalog.validatePreferences(parsed.preferences),summary:parsed.summary,trace:parsed.trace})}
  }
  if(path==='/api/preferences'){
    const pref=catalog.validatePreferences(data.preferences)
    if(data.preferencesVersion!==undefined&&data.preferencesVersion!==preferencesVersion)fail(409,'其他页面已修改偏好，请重新核对')
    const saved=await withHelper(me,async()=>preferencesVersion===0?
      await query('INSERT OR IGNORE INTO tuntun6_preferences(campus,actor,value,version,updated) SELECT ?,?,?,1,? WHERE EXISTS (SELECT 1 FROM tuntun6_sessions WHERE digest=? AND expires>?)',
        code,me,JSON.stringify(pref),now,digest,now).run():
      await query('UPDATE tuntun6_preferences SET value=?, version=version+1, updated=? WHERE campus=? AND actor=? AND version=? AND EXISTS (SELECT 1 FROM tuntun6_sessions WHERE digest=? AND expires>?)',
        JSON.stringify(pref),now,code,me,preferencesVersion,digest,now).run())
    if(!saved.meta.changes){await verify();fail(409,'其他页面已修改偏好，请重新核对')}
    preferences[me]=pref
    preferencesVersion++
  }
  const availability={}
  for(const [id,pref] of Object.entries(preferences)){
    if(pref.status==='busy'&&pref.busyUntil!=null&&pref.busyUntil<=now){
      pref.status='available'
      pref.busyUntil=null
    }
    availability[id]=pref.status
  }
  const privacyMap={}
  try{
    const privRows=await query('SELECT actor,settings_json FROM tuntun6_privacy WHERE campus=?',code).all()
    for(const row of privRows?.results||[]){
      try{privacyMap[row.actor]=JSON.parse(row.settings_json)}catch{}
    }
  }catch{}
  const visiblePeople=campusViewPeople(profiles,me,privacyMap)
  const status={...common,people:visiblePeople,me,campus:code,expiresAt,online,availability,preferences:preferences[me],preferencesVersion,
    ...(hasStandIns?{standIns,matchInfo:catalog.matchInfo?.()}:{})}
  return {me,id:await hash(code),preferences,privacyMap,status,verify,withHelper,now}
}
