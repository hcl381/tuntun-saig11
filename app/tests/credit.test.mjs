import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {CREDIT_RULE, credit_ruleText, credit_score, credit_compute, credit_install, credit_view,
  credit_verdict, credit_dispatchMap, credit_fromOrder} from '../server/credit.mjs'
import {generate} from '../tools/gen-credit-history.mjs'

const fixture = readFileSync(new URL('../server/credit-history.json',import.meta.url),'utf8')
const api = credit_install(JSON.parse(fixture))
const day = 86400000, t = Date.parse('2026-12-19T00:00:00+08:00')
const joined = {a:0,b:0,c:0,d:0,e:0}
const order = (id,props={}) => ({id:String(id),src:'l',o:'a',h:'b',v:t,d:null,a:t-180000,f:2,sh:4,so:5,...props})
const compute = (rows,dates={},now=t) => credit_compute(rows,[],{...joined,...dates},now)
const kept = result => [...result.verdicts].filter(([,v])=>v.kept).map(([id])=>id)

test('U1 陈晨的公开例题',()=>{
  const {people} = api.view(api.compute([],t),'agent3')
  const p = people.agent3
  assert.deepEqual([p.n,p.h,p.m,p.late,p.stars,p.score,p.rows.length],[14,14,14,0,67,98,14])
})

test('U2 一万组独立有理数运算，含无接单和半分边界',()=>{
  let seed = 143
  const int = max => ((seed = Math.imul(seed,1664525)+1013904223>>>0) % (max+1))
  for (let i=0;i<10000;i++) {
    const h=int(40), late=int(h), m=1+int(39), stars=m+int(4*m)
    const H=BigInt(h || 1), M=BigInt(m)
    const a=60n*(H-BigInt(late)), b=40n*BigInt(stars)
    const num=a*5n*M + b*H, den=H*5n*M
    const expected = num/den + (num%den*2n>=den ? 1n : 0n)
    const score = credit_score({n:Math.max(3,h,m),h,late,m,stars})
    assert.equal(BigInt(score.num)*den,BigInt(score.den)*num)
    assert.equal(score.score,Number(expected))
  }
})

test('U3 无序配对、7 天边界、空单不占名额、多重命中和相同时刻按单号排序',()=>{
  const series = Array.from({length:8},(_,i)=>order(i+1,{v:t+i*day}))
  assert.deepEqual(kept(compute(series.reverse())),['1','8'])
  const result = compute([order(1),order(2,{h:'c'}),order(3,{o:'b',h:'a',v:t+7*day-60000}),order(4,{v:t+7*day})])
  assert.deepEqual(kept(result),['1','2','4'])
  assert.deepEqual(kept(compute([order(1,{f:1}),order(2,{v:t+day})])),['2'])
  const same = compute([order(2,{a:t-1000}),order(1)])
  assert.deepEqual(kept(same),['1'])
  assert.deepEqual(credit_verdict(same,'2').texts.map(s=>s[0]),['①','②'])
})

test('U4 179 秒与 180 秒，1 与 2 积分，不看星级，未送达不算快单',()=>{
  for (const sh of [1,4]) {
    for (const [props,ok] of [[{a:t-179000},false],[{},true],[{f:1},false],
      [{v:null,d:t,f:1},false],[{v:null,d:t,a:t-1},true],[{a:null},true]]) {
      assert.equal(credit_verdict(compute([order(1,{...props,sh})]),'1').kept,ok)
    }
  }
  assert.equal(credit_verdict(compute([order(1,{f:1,a:t-500})]),'1').texts.length,2)
})

test('U5 新号去重、双向、满 7 天、滑动窗口、重叠窗口与 1 星',()=>{
  const dates = {b:t,c:t,d:t,e:t}
  const batch = [order(1,{sh:1}),order(2,{o:'c',h:'a',so:1}),order(3,{h:'d',sh:1})]
  assert.deepEqual(kept(compute(batch,dates)),[])
  assert.deepEqual(kept(compute(batch.slice(0,2),dates)),['1','2'])
  assert.equal(compute([...batch.slice(0,2),order(4)],dates).groups.sybil.length,0)
  assert.deepEqual(kept(compute(batch,{...dates,d:t-7*day})),['1','2','3'])
  const spread = batch.map((x,i)=>({...x,v:t+i*4*day}))
  assert.equal(compute(spread,{b:t,c:t+4*day,d:t+8*day}).groups.sybil.length,0)
  const overlap = [...batch,order(4,{h:'e'})].map((x,i)=>({...x,v:t+i*3*day}))
  const result = compute(overlap,{b:t,c:t+3*day,d:t+6*day,e:t+9*day})
  assert.deepEqual(kept(result),[])
  assert.ok(result.people.a.rows.every(r=>r.flags.length===1))
})

test('U6 正点、晚 1 毫秒、无截止、截止时刻计入一次、补送达不改计入时刻',()=>{
  const check = (v,d,now=t) => compute([order(1,{v,d})],{},now)
  assert.deepEqual(credit_verdict(check(t,t),'1'),{kept:true,texts:[]})
  assert.equal(check(t+1,t).people.b.late,1)
  assert.equal(check(t,null).people.b.late,0)
  assert.equal(credit_verdict(check(null,null),'1'),null)
  assert.equal(credit_verdict(check(null,t,t-1),'1'),null)
  for (const [v,now] of [[null,t],[null,t+1],[t+day,t+day]]) {
    const result = check(v,t,now)
    assert.equal(result.people.b.late,1)
    assert.equal(result.people.b.rows[0].day,'2026-12-19')
    assert.match(credit_verdict(result,'1').texts[0],/记违约 1 次/)
  }
})

test('U7 缺评和补评只影响对应收星人',()=>{
  for (const sh of [null,3]) {
    const {a,b} = compute([order(1,{sh})]).people
    assert.deepEqual([a.h,a.m,a.stars],[0,1,5])
    assert.deepEqual([b.h,b.m,b.stars],[1,Number(sh!=null),sh ?? 0])
  }
})

test('U8 不签收、不回评、单向低分和取货未送达',()=>{
  for (const so of [null,5]) {
    const {a,b} = compute([order(1,{d:t-1,sh:1,so})]).people
    assert.deepEqual([b.late,b.m,b.stars,a.late],[1,1,1,0])
  }
  for (const status of ['picked','delivered']) {
    const x = credit_fromOrder('1',{task:{status,owner:'a',helper:'b',deadlineAt:t,fee:5,
      deliveredAt:status==='picked'?null:t}})
    const {b}=compute([x]).people
    assert.deepEqual([b.n,b.m,b.late],[1,0,Number(status==='picked')])
  }
})

test('U9 新人门槛和只发单的履约率',()=>{
  const rows = ['b','c','d'].map((h,i)=>order(i,{h}))
  for (const data of [rows.slice(0,2),rows.map(r=>({...r,so:null})),[...rows.slice(0,2),order(3)]]) {
    const res = compute(data)
    assert.equal(res.people.a.score,null)
    assert.deepEqual(credit_dispatchMap(res).a,{score:70,newbie:true})
  }
  assert.equal(compute(rows).people.a.score,100)
})

test('U10 生成器逐项自检并对照已提交 JSON',()=>{
  assert.deepEqual(JSON.parse(generate()),JSON.parse(fixture))
})

test('U11 每个阈值改变时，规则原文跟随',()=>{
  assert.ok(Object.isFrozen(CREDIT_RULE))
  const base = credit_ruleText().join('\n')
  for (const k of Object.keys(CREDIT_RULE)) {
    const text = credit_ruleText({...CREDIT_RULE,[k]:113}).join('\n')
    assert.notEqual(text,base)
    assert.match(text,/113/)
  }
})

test('U12 固定种子，两次输出均逐字节一致',()=>{
  assert.equal(generate(),fixture)
  assert.equal(generate(),fixture)
})

test('U13 北京时间次日，本人的时间，所有明细按白名单裁剪',()=>{
  const x = order(1,{v:Date.parse('2026-12-19T23:30:00Z'),item:'secret',place:'secret',messages:['secret']})
  const result = compute([x])
  const view = credit_view(result,'a')
  assert.equal(view.people.a.rows[0].day,'2026-12-20')
  assert.equal(view.people.a.rows[0].time,'07:30')
  assert.equal(view.people.b.rows[0].time,null)
  assert.equal(credit_view(result,'b').people.b.rows[0].time,'07:30')
  assert.doesNotMatch(JSON.stringify(view),/secret/)
})

test('U14 当前帮手最后一次 ACCEPT，改约、换人、未成交和评价方向',()=>{
  const task={status:'done',helper:'b',owner:'a',ratings:{blue:1,helper:4},fee:9}
  const messages=['ACCEPT','ACCEPT','REVISE','APPROVE','ACCEPT'].map((type,i)=>
    ({type,to:i===4?'c':'b',time:new Date(t+i).toISOString()}))
  const read = props => credit_fromOrder('live',{task:{...task,...props},messages})
  assert.deepEqual(read({}),{id:'live',src:'l',o:'a',h:'b',a:t+1,v:null,d:null,f:9,sh:1,so:4})
  assert.equal(read({helper:'c'}).a,t+4)
  assert.equal(read({helper:'d'}).a,null)
  for (const props of [{status:'reconfirm'},{status:'matching'},{helper:null}]) assert.equal(read(props),null)
})
