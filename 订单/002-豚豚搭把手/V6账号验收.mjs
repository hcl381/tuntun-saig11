// ./sm node 订单/002-豚豚搭把手/V6账号验收.mjs
// 本机运行打包后的 Worker，真实 SQLite，R2 和模型只使用内存替身。
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {MemoryDB} from './公网预验.mjs'
import {MemoryBucket} from './房间验收.mjs'
import bundle from '../../成果/002-豚豚搭把手/三人版/build-worker.cjs'

export async function setup(){
  const source=bundle('<html>测试</html>')
  const create=async()=> (await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64')+'#'+crypto.randomUUID())).default
  const DB=new MemoryDB(),BUCKET=new MemoryBucket()
  const env={DB,BUCKET,SAIG_API_KEY:'fictional-not-a-real-key'}
  const origin='https://school.test'
  const worker=await create()
  async function api(route,data,token,status=200,custom=worker){
    const headers={origin,'content-type':'application/json'}
    if(token)headers.authorization='Bearer '+token
    const response=await custom.fetch(new Request(origin+'/api/'+route,{
      method:data===undefined?'GET':'POST',headers,body:JSON.stringify(data)
    }),env,{})
    const result=await response.json()
    assert.equal(response.status,status,route+' '+(result.error||'响应状态不符'))
    assert(!JSON.stringify(result).includes(env.SAIG_API_KEY))
    if(route!=='login')assert(!JSON.stringify(result).includes('"token"'))
    return result
  }
  const status=await api('status')
  const login=async(id,campus,code=200)=>{
    const {studentId,password}=status.accounts.find(a=>a.id===id)
    return (await api('login',{studentId,password,campus},null,code)).token
  }
  const state=(token,status=200)=>api('state',undefined,token,status)
  const pulse=(token,leave=false)=>api('presence',{leave},token)
  return {DB,BUCKET,api,state,pulse,login,status,create}
}

async function run(){
  const {DB,BUCKET,api,state,pulse,login,status,create}=await setup()
  try{
    assert.equal(status.people.length,24)
    assert.deepEqual(status.accounts.map(p=>p.studentId),Array.from({length:24},(_,i)=>String(20260001+i)))
    assert.equal(new Set(status.accounts.map(p=>p.id)).size,24)
    assert(status.people.every(p=>!('free'in p)&&!('rule'in p)&&!('slots'in p)))
    assert.equal(status.accounts[0].id,'blue')
    await api('room',{},null,404)
    await api('login',{studentId:'20260001',password:'wrong'},null,401)
    await api('login',{studentId:'20260001',password:"' OR 1=1 --"},null,401)
    await login('blue','../',400)
    await api('state',undefined,null,401)
    await api('preferences/parse',{text:'只接还书'},null,401)
    const first=await login('blue',''),second=await login('blue'),helper=await login('agent2',' main ')
    assert.notEqual(first,second)
    assert.equal((await state(first)).campus,'MAIN')
    assert.deepEqual((await state(first)).online,['agent2','blue'])
    const isolated=await login('agent2',' 比赛_ab-9 ')
    assert.equal((await state(isolated)).campus,'比赛_AB-9')
    assert.deepEqual((await state(isolated)).online,['agent2'])
    assert(!JSON.stringify(await DB.prepare('SELECT * FROM tuntun6_sessions').all()).includes(first))
    await api('logout',{},first)
    await state(first,401)
    assert.deepEqual((await state(second)).online,['agent2','blue'])
    await pulse(second,true)
    assert.deepEqual((await state(helper)).online,['agent2'])
    await pulse(second)
    await api('presence',{leave:true,me:'agent2'},second,400)
    console.log('24 个体验账号、统一校园、独立比赛码、注销当前令牌、多端去重与重新在线通过')
    const initial=await state(helper)
    const pref={...initial.preferences,status:'busy',busyUntil:Date.now()+3600000,skills:['其他'],
      slots:[{days:'weekend',start:'13:17',end:'14:16'}],
      exceptions:[{date:'2030-02-18',start:'19:34',end:'20:11',available:false}],
      note:'私有偏好小提琴',maxOrders:2,minFee:39,maxDistance:350}
    const save=(preferences,preferencesVersion,status=200)=>api('preferences',{preferences,preferencesVersion},helper,status)
    for(const invalid of [{maxOrders:0},{minFee:51},{busyUntil:'未知'},{status:'online'},{slots:[{days:'daily',start:'12:30',end:'11:30'}]},
      {exceptions:[{...pref.exceptions[0],date:'2027-02-29'}]},{note:'https://example.invalid'}])await save({...pref,...invalid},0,400)
    const edited=await save(pref,0)
    assert.equal(edited.preferencesVersion,1)
    assert.deepEqual(edited.preferences,pref)
    await save(initial.preferences,0,409)
    const other=await state(second)
    assert.equal(other.availability.agent2,'busy')
    assert.equal((await state(isolated)).availability.agent2,'available')
    for(const key of ['私有偏好小提琴','13:17','19:34','2030-02-18'])assert(!JSON.stringify(other).includes(key))
    const helper2=await login('agent2','MAIN')
    const worker2=await create()
    assert.deepEqual((await api('state',undefined,helper2,200,worker2)).preferences,pref)
    assert.equal((await DB.prepare('SELECT COUNT(*) AS n FROM tuntun6_accounts').first()).n,24)
    const race=await Promise.all([10,11].map(minFee=>save({...pref,minFee},1).then(()=>200).catch(e=>e.actual)))
    assert.deepEqual(race.sort(),[200,409])
    const expired=await save({...pref,busyUntil:Date.now()-1},2)
    assert.equal(expired.availability.agent2,'available')
    assert.equal(expired.preferences.busyUntil,null)
    console.log('偏好校验、仅本人可见、跨浏览器读回、重复初始化、并发保存与忙碌过期通过')
    const before=await state(helper)
    const suggestion={...before.preferences,status:'paused',minFee:8}
    let count=0
    globalThis.fetch=async(_url,init)=>{
      const input=JSON.parse(JSON.parse(init.body).messages[1].content)
      assert.equal(input.me,'agent2')
      assert.equal(input.previous.note,pref.note)
      count++
      return Response.json({id:'fake-call-id',model:'qwen4-max',choices:[{message:{content:JSON.stringify({
        preferences:suggestion,summary:'暂停接单，最低八积分，请核对后保存。'
      })}}]})
    }
    const parsed=await api('preferences/parse',{text:'请暂停接单，八积分起。',me:'blue'},helper)
    assert.equal(count,1)
    assert.equal(parsed.trace.source,'llm')
    assert.deepEqual(parsed.preferences,suggestion)
    assert.deepEqual((await state(helper2)).preferences,before.preferences)
    await save(parsed.preferences,before.preferencesVersion)
    assert.equal((await state(second)).availability.agent2,'paused')
    globalThis.fetch=async()=>new Response('',{status:502})
    await api('preferences/parse',{text:'改成其他服务'},helper,502)
    assert.deepEqual((await state(helper)).preferences,suggestion)
    await DB.prepare('UPDATE tuntun6_sessions SET seen=0 WHERE actor=?').bind('agent2').run()
    assert.deepEqual((await state(second)).online,['blue'])
    await DB.prepare('UPDATE tuntun6_sessions SET expires=1 WHERE actor=?').bind('agent2').run()
    await state(helper2,401)
    await state(helper,401)
    assert.equal((await state(second)).me,'blue')
    assert.equal(BUCKET.items.size,0)
    console.log('模型预览未自动保存、手动确认、上游故障无规则替代、租约和登录有效期通过')
  }finally{DB.close()}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const actual=globalThis.fetch
  globalThis.fetch=async()=>{throw Error('不允许外发')}
  run().catch(e=>{console.error(e.name,e.message.slice(0,250),e.stack?.split('\n').find(l=>l.includes('V6账号验收.mjs')));process.exitCode=1})
    .finally(()=>{globalThis.fetch=actual})
}
