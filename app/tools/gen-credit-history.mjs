import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {credit_install} from '../server/credit.mjs'

const seed = 'saig14-v2'
const day = 86400000, minute = 60000
const start = Date.parse('2026-11-19T00:00:00+08:00')
const iso = ms => new Date(ms + 8 * 3600000).toISOString().slice(0,19) + '+08:00'
const id = i => i === 0 ? 'blue' : 'agent' + i
const ids = Array.from({length:24}, (_,i) => id(i))
const demo = [0,2,3,10].map(id)
const recent = [20,21,22].map(id)
const pair = (a,b) => [a,b].sort().join('/')
const inRange = (n,a,b) => n >= a && n <= b

function randomInt() {
  let s = [...seed].reduce((n,c) => Math.imul(n ^ c.charCodeAt(0), 16777619), 2166136261)
  return (lo,hi) => {
    s = (s + 0x6d2b79f5) | 0
    let x = Math.imul(s ^ s >>> 15, 1 | s)
    x ^= x + Math.imul(x ^ x >>> 7, 61 | x)
    return lo + Math.floor(((x ^ x >>> 14) >>> 0) / 4294967296 * (hi - lo + 1))
  }
}

function sample(rand) {
  const joined = Object.fromEntries(ids.map(x => [x, recent.includes(x) ? '2026-12-08' : '2026-09-01']))
  const rows = []
  function add(tag, o, h, date, opts = {}) {
    const v = start + date * day + (opts.at ?? rand(540,1260)) * minute
    const d = v + (opts.slack ?? rand(2,18)) * minute
    const a = v - (opts.duration ?? rand(15,48)) * minute
    rows.push({tag, o:id(o), h:id(h), a, d, v:opts.missing ? null : v, f:opts.f ?? rand(3,12),
      sh:opts.sh ?? 5, so:5})
  }
  for (let i=0; i<6; i++) add('G1', i%2 ? 11 : 5, i%2 ? 5 : 11, 23+i, {duration:rand(15,40), f:rand(3,6)})
  add('G2',4,9,3,{duration:100/60})
  add('G2',4,12,8,{duration:2})
  add('G2',4,13,12,{f:1})
  add('G2',4,14,17,{f:1})
  add('B8',14,4,20)
  for (let i=0; i<3; i++) {
    add('G3',20+i,8,[20,21,23][i])
    for (let k=0;k<4;k++) add('regular',20+i,12+(k+i)%6,26+k)
  }
  add('B1',1,2,2,{duration:3})
  add('B2',2,6,3,{f:2})
  add('B3',7,9,4,{at:720})
  add('B3',9,7,11,{at:720})
  add('B4',20,19,22)
  add('B4',21,19,23)
  add('B4',22,19,26,{at:0})
  add('B5',0,6,9,{slack:0})
  add('B5',6,8,10,{slack:-1})
  add('B7',9,15,5,{missing:true})
  add('B7',15,16,7,{missing:true})
  for (let i=0;i<14;i++) add('example',i<3 ? i : i+1+(i>=10 ? 1 : 0),3,2+i*2,{sh:i%5===0 ? 4 : 5})

  // 固定边界单之外，同一对只出现一次，避免意外撞上 7 天窗口。
  const used = new Set(rows.map(r => pair(r.o,r.h)))
  const pool = []
  for (let i=0;i<24;i++) for (let j=i+1;j<24;j++) {
    if ([i,j].some(n => [3,11,20,21,22].includes(n)) || used.has(pair(id(i),id(j)))) continue
    pool.push([i,j])
  }
  for (let i=pool.length-1;i>0;i--) {
    const j = rand(0,i)
    ;[pool[i],pool[j]] = [pool[j],pool[i]]
  }
  for (let i=0;rows.length<200;i++) {
    const [o,h] = rand(0,1) ? pool[i] : pool[i].reverse()
    add(i<5 ? 'B6' : 'random',o,h,rand(0,demo.includes(id(o)) && demo.includes(id(h)) ? 22 : 29),
      {slack:i>=5 && i<14 ? -rand(2,11) : rand(1,18), f:rand(2,15), duration:rand(12,60)})
  }
  const star = () => {
    const x = rand(1,100)
    return x<=3 ? rand(1,2) : x<=12 ? 3 : x<=41 ? 4 : 5
  }
  for (const r of rows) {
    if (r.tag === 'B7') r.sh = r.so = null
    else if (r.tag !== 'example' && !r.tag.startsWith('G')) {
      r.sh = star()
      r.so = star()
      if (r.tag === 'B6') r[rand(0,1) ? 'sh' : 'so'] = null
    }
  }
  rows.sort((a,b) => a.a-b.a)
  const orders = rows.map(({tag,a,v,d,...r}, i) => ({
    id:'H'+String(i+1).padStart(3,'0'), ...r, a:iso(a), v:v == null ? null : iso(v), d:iso(d)
  }))
  return {json:{version:2, seed, range:['2026-11-19','2026-12-18'], joined, orders}, tags:rows.map(r => r.tag)}
}

function distribution(orders) {
  const stars = orders.flatMap(r => [r.sh,r.so]).filter(s => s != null)
  const pct = n => 100 * stars.filter(s => s===n).length / stars.length
  return inRange(pct(5),55,70) && inRange(pct(4),20,30) && pct(3)<=10 && inRange(pct(1)+pct(2),2,5)
}

export function checkHistory(json, tags) {
  const {orders,joined} = json
  assert.equal(orders.length,200)
  assert.deepEqual(Object.keys(joined),ids)
  const api = credit_install(json)
  const result = api.compute([],start+30*day)
  const {people, groups} = api.view(result,'agent3')
  assert.equal(groups.pair.length,1)
  assert.equal(groups.empty.length,4)
  assert.equal(groups.sybil.length,1)
  assert.deepEqual(groups.sybil[0].accounts.map(c=>c.id),recent)
  assert.equal(groups.sybil[0].target,'agent8')
  assert.deepEqual(ids.filter(x => people[x].newbie),['agent11'])
  const p = people.agent3
  assert.deepEqual([p.n,p.h,p.m,p.late,p.stars,p.score],[14,14,14,0,67,98])
  assert.ok(people.agent8.late>=1)
  for (const x of recent) {
    assert.equal(joined[x],'2026-12-08')
    assert.ok(people[x].rows.filter(r=>r.kept && r.day>='2026-12-15').length>=3)
  }
  for (const x of Object.values(people)) if (!x.newbie) assert.ok(!inRange(x.num/x.den%1,.49,.51))
  assert.ok(distribution(orders))
  assert.ok(inRange(orders.filter(r=>!r.v || r.v>r.d).length,8,16))
  assert.equal(orders.filter(r=>!r.v).length,2)
  assert.ok(inRange(orders.filter(r=>(r.so==null)!==(r.sh==null)).length,4,6))
  const tagged = key => orders.filter((r,i) => tags[i]===key)
  assert.equal(tagged('G1').length,6)
  assert.equal(tagged('G2').length,4)
  assert.equal(tagged('G3').length,3)
  assert.equal(Date.parse(tagged('B3')[1].v)-Date.parse(tagged('B3')[0].v),7*day)
  assert.equal(Date.parse(tagged('B4')[2].v),start+26*day)
  assert.equal(Date.parse(tagged('B5')[0].v)-Date.parse(tagged('B5')[0].d),0)
  assert.equal(Date.parse(tagged('B5')[1].v)-Date.parse(tagged('B5')[1].d),minute)
  for (const [i,r] of orders.entries()) {
    const tag = tags[i]
    assert.equal(r.id,'H'+String(i+1).padStart(3,'0'))
    assert.ok(ids.includes(r.o) && ids.includes(r.h) && r.o!==r.h)
    assert.ok(Number.isInteger(r.f) && inRange(r.f,tag==='G2'?1:2,15))
    for (const time of [r.a,r.d,r.v].filter(Boolean)) assert.ok(inRange(Date.parse(time),start,start+30*day-1))
    assert.ok(r.a < r.d)
    if (demo.includes(r.o) && demo.includes(r.h)) assert.ok((r.v ?? r.d)<'2026-12-12')
    if (r.v == null) assert.deepEqual([tag,r.sh,r.so],['B7',null,null])
    else {
      const duration = (Date.parse(r.v)-Date.parse(r.a))/minute
      if (tag==='B1') assert.equal(duration,3)
      else if (tag==='G2' && r.f>1) assert.ok(inRange(duration,1,2.5))
      else assert.ok(inRange(duration,8,60))
    }
    if (tag==='B2') assert.equal(r.f,2)
    const expected = tag==='G1' && r!==tagged('G1')[0] ? [1] : tag==='G2' ? [2] : tag==='G3' ? [3] : []
    for (const who of [r.o,r.h]) {
      const row = people[who].rows.find(x => x.id===r.id)
      assert.equal(row.kept,!expected.length)
      assert.deepEqual(row.flags.map(f=>f.rule),expected)
      assert.equal(row.done,who===r.o ? null : !r.v ? 'undelivered' : r.v>r.d ? 'late' : 'onTime')
    }
  }
}

export function generate() {
  const rand = randomInt()
  for (let attempt=0;attempt<1000;attempt++) {
    const {json,tags} = sample(rand)
    if (!distribution(json.orders)) continue
    const api = credit_install(json)
    const next = start + 30*day
    const {people} = api.compute([],next)
    // 演示脚本中阿远收到 3 星，整数分也要看得出变化。
    const demoRun = api.compute([{id:'demo', src:'l', o:'blue', h:'agent10', a:next-4*minute,
      v:next, d:next+minute, f:6, sh:3, so:null}],next)
    if (demoRun.people.agent10.score >= people.agent10.score) continue
    if (Object.values(people).some(p => !p.newbie && inRange(p.num/p.den%1,.49,.51))) continue
    checkHistory(json,tags)
    return JSON.stringify(json,null,2)+'\n'
  }
  throw Error('固定种子的候选数据未通过分布检查')
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  writeFileSync(new URL('../server/credit-history.json',import.meta.url),generate())
}
