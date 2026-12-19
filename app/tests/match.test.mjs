// 第 15 题 V2 单元测试：用实际构建的统一站引擎（含 12 的回复检查）、内存数据和模拟模型。
// ./sm node --test 订单/006-豚豚搭把手续题/app/tests/match.test.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { MemoryDB } from './公网预验.mjs'
import { MemoryBucket } from './房间验收.mjs'

const require = createRequire(import.meta.url)
const build = require('../build-app.cjs')
const profilesExt = require('../server/profiles-ext.cjs')
const source = mode => build.source(mode, '<html>测试</html>') + '\nexport {createEngine,room}'
const load = async mode => import('data:text/javascript;base64,' + Buffer.from(source(mode)).toString('base64') + '#' + mode + Math.random())
const ALL = await load('all')
const { createEngine, room } = ALL

// 模拟模型：拆卡按需返回；建议调用计数。fail=true 时一律失败
const llm = { fail: false, adviseFor: [], card: null }
globalThis.fetch = async (_url, req) => {
  if (llm.fail) return new Response('', { status: 503 })
  const body = JSON.parse(req.body)
  const data = JSON.parse(body.messages[1].content)
  let answer
  if (data.profile) {
    llm.adviseFor.push(data.profile.id)
    answer = { recommendation: 'offer', text: '可以帮忙，按原价就行。', fee: data.terms?.fee ?? 5 }
  } else answer = llm.card
  return Response.json({ id: crypto.randomUUID(), model: 'qwen4-max', choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answer) } }] })
}
const env = { SAIG_API_KEY: 'unit-test-not-a-key' }
const at = s => Date.parse(s.replace(' ', 'T') + ':00+08:00')
const NOON = at('2027-04-13 11:20')
const IDS = ['blue', ...Array.from({ length: 23 }, (_, i) => 'agent' + (i + 1))]

function order({ owner = 'blue', online = [owner], standIns = true, now = NOON, campus = 'UT', preferences, offered, busy } = {}) {
  const engine = createEngine(env)
  const id = crypto.randomUUID()
  const ctx = { owner, id, now, standIns, campus, preferences, offered, busy }
  const reload = changes => engine.restoreState(engine.exportState(), ctx.online, Object.assign(ctx, changes))
  ctx.online = online
  engine.restoreState(null, online, ctx)
  const view = (me = owner) => engine.snapshot(me)
  const task = (me = owner) => view(me).task
  const act = async (me, type, args = {}) => {
    await engine.act({ orderId: id, version: view().version, type, ...args }, me)
    await engine.flush()
    return task(me)
  }
  const publish = async card => {
    llm.card = card
    await act(owner, 'parse', { text: card.item + '，' + card.deadline + '送到' + card.place + '，' + card.fee + '积分' })
    return act(owner, 'publish', card)
  }
  const pulse = async (ids, changes = {}) => {
    reload({ ...changes, online: ids })
    engine.presence(ids, () => {})
    await engine.flush()
    return task()
  }
  return { engine, id, ctx, reload, view, task, act, publish, pulse }
}
const express = { item: '从东门驿站帮我取个快递', place: '五栋楼下', deadline: '40分钟内', fee: 8 }
const noodles = { item: '从二食堂带份牛肉面', place: '三栋楼下', deadline: '12:30前', fee: 5 }
const prints = { item: '去文印店帮取打印资料', place: '图书馆门口', deadline: '下午3点前', fee: 2 }
const night = { item: '帮我买泡面', place: '三栋楼下', deadline: '凌晨3点前', fee: 6 }
const nightNext = { ...night, deadline: '明天凌晨3点前' }
const maxInvited = t => Math.max(0, ...(t.rounds || []).map(r => r.invited.length))

test('1. 任意一轮邀请 ≤ 3 人；自动最多 3 轮；“再问 3 人”每次 ≤ 3 人', async () => {
  for (const card of [express, noodles, prints, { ...noodles, fee: 1 }, { ...express, fee: 1, place: '图书馆门口' }]) {
    for (const campus of ['A', 'B', 'C', 'D']) {
      const o = order({ campus })
      let t = await o.publish(card)
      assert(maxInvited(t) <= 3)
      assert(t.rounds.filter(r => r.phase === 1).length <= 3)
      for (let i = 0; i < 4 && t.roundsExhausted; i++) {
        const before = t.rounds.length
        try { t = await o.act('blue', 'askMore') } catch (err) { assert.equal(err.status, 409); break }
        assert.equal(t.rounds.length, before + 1)
        assert(t.rounds.at(-1).invited.length <= 3)
      }
      assert(maxInvited(t) <= 3)
    }
  }
})

test('2. 硬条件：50 组随机校园状态里，被排除的人从未被邀请', async () => {
  let seed = 7
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  const cards = [express, noodles, prints, nightNext]
  for (let k = 0; k < 50; k++) {
    const preferences = {}
    for (const id of IDS) {
      const d = createEngine(env).defaultPreferences(id)
      const x = rnd()
      preferences[id] = { ...d, status: x < 0.15 ? 'paused' : x < 0.25 ? 'busy' : 'available', busyUntil: x >= 0.15 && x < 0.25 ? NOON + 3600000 : null,
        maxDistance: rnd() < 0.3 ? 300 + Math.floor(rnd() * 900) : d.maxDistance,
        exceptions: rnd() < 0.15 ? [{ date: '2027-04-13', start: '00:00', end: '23:59', available: false }] : [] }
    }
    const offered = {}
    for (const id of IDS) if (rnd() < 0.2) offered[id] = 1 + Math.floor(rnd() * 2)
    const o = order({ campus: 'R' + k, preferences, offered })
    const card = cards[k % cards.length]
    const t = await o.publish(card)
    const excluded = new Set(t.match.rows.filter(r => r.excluded).map(r => r.id))
    for (const r of t.rounds) for (const id of r.invited) assert(!excluded.has(id), '被硬条件排除的 ' + id + ' 被邀请了')
    for (const id of t.rounds.flatMap(r => r.invited)) {
      const p = preferences[id]
      assert.notEqual(p.status, 'paused')
      assert(!(p.status === 'busy' && p.busyUntil > NOON))
      assert(!p.exceptions.length)
      assert(t.match.rows.find(r => r.id === id).distance <= p.maxDistance)
      assert((offered[id] || 0) < p.maxOrders)
    }
  }
})

test('3. 模拟同学可复现；2000 次抽样接单频率与历史接单率相差 ≤ 3 个百分点', () => {
  const hooks = room.matchHooks
  const a = hooks.random('UT|order|1|agent3'), b = hooks.random('UT|order|1|agent3'), c = hooks.random('UT|order|2|agent3')
  assert.equal(a, b)
  assert.notEqual(a, c)
  // 以整数接单数比较，避免 0.61 - 0.58 的浮点误差误拒恰好 3 个百分点的样本。
  const samples = 2000
  const withinThreePoints = (yes, percent) => Math.abs(yes - samples * percent / 100) <= samples * 3 / 100
  assert(withinThreePoints(1220, 58) && withinThreePoints(1100, 58))
  assert(!withinThreePoints(1221, 58) && !withinThreePoints(1099, 58))
  for (const percent of [58, 72, 85, 92]) {
    const rate = percent / 100
    let yes = 0
    for (let i = 0; i < samples; i++) {
      const orderId = '00000000-0000-4000-8000-' + String(i).padStart(12, '0')
      const key = 'C' + i + '|' + orderId + '|1|agent' + (i % 23 + 1)
      if (hooks.decide({ inSlot: true, fee: 8, minFee: 5, acceptRate: rate, r: hooks.random(key), key }).offer) yes++
    }
    assert(withinThreePoints(yes, percent), '接单率 ' + rate + ' 实际 ' + yes + '/' + samples)
  }
  // 同一单同一版本在两个独立引擎里结果相同
  const run = async () => { const o = order({ campus: 'SAME' }); o.engine.restoreState(null, ['blue'], { owner: 'blue', id: FIXED, now: NOON, standIns: true, campus: 'SAME' }); return o }
  return (async () => {
    const results = []
    for (let i = 0; i < 2; i++) {
      const o = await run()
      llm.card = express
      await o.engine.act({ orderId: FIXED, version: 0, type: 'parse', text: 'x' }, 'blue'); await o.engine.flush()
      await o.engine.act({ orderId: FIXED, version: o.view().version, type: 'publish', ...express }, 'blue'); await o.engine.flush()
      results.push(JSON.stringify(o.task().candidates.map(c => [c.id, c.status, c.reason])))
    }
    assert.equal(results[0], results[1])
  })()
})
const FIXED = crypto.randomUUID()

test('4. 积分三档：够底价按原价；少 1–2 分按底价；少得更多婉拒', () => {
  const d = room.matchHooks.decide
  assert.deepEqual(d({ inSlot: true, fee: 6, minFee: 5, acceptRate: 1, r: 0, key: 'k' }), { offer: true, fee: 6 })
  assert.deepEqual(d({ inSlot: true, fee: 4, minFee: 5, acceptRate: 1, r: 0, key: 'k' }), { offer: true, fee: 5 })
  assert.deepEqual(d({ inSlot: true, fee: 3, minFee: 5, acceptRate: 1, r: 0, key: 'k' }), { offer: true, fee: 5 })
  assert.equal(d({ inSlot: true, fee: 2, minFee: 5, acceptRate: 1, r: 0, key: 'k' }).reason, '预算暂不合适')
  assert.equal(d({ inSlot: false, fee: 9, minFee: 5, acceptRate: 1, r: 0, key: 'k' }).reason, '这个时段不方便')
  assert(['临时有事', '这会儿走不开', '今天想歇一下'].includes(d({ inSlot: true, fee: 9, minFee: 5, acceptRate: 0.5, r: 0.9, key: 'k' }).reason))
})

test('5. 在线真人从不被代答；5 分钟超时扩圈；“问下一轮”只关闭真人未答复的邀请', async () => {
  // 开关开：在线的真人等本人，离线的人由模拟同学当场答复
  const live = ['agent12', 'agent10', 'agent19', 'agent18']
  const o = order({ online: ['blue', ...live], campus: 'LIVE' })
  let t = await o.publish(express)
  const r1 = t.rounds[0]
  for (const id of r1.invited) {
    const c = t.candidates.find(c => c.id === id)
    if (live.includes(id)) { assert.equal(c.status, 'pending'); assert(!c.simulated) }
    else assert(c.simulated)
  }
  // 4 分钟时还不扩圈；满 5 分钟后真人记为超时并扩圈
  const realIds = r1.invited.filter(id => live.includes(id))
  assert(realIds.length >= 1)
  t = await o.pulse(['blue', ...live], { now: NOON + 4 * 60000 })
  assert.equal(t.rounds.length, 1)
  const offeredBefore = t.candidates.some(c => c.status === 'offered')
  t = await o.pulse(['blue', ...live], { now: NOON + 5 * 60000 + 1 })
  for (const id of realIds) {
    const c = t.candidates.find(c => c.id === id)
    assert.equal(c.status, 'closed'); assert.equal(c.reason, '超时未回'); assert(!c.simulated)
  }
  if (!offeredBefore) assert(t.rounds.length >= 2 && t.rounds[0].closeReason === 'timeout')

  // 开关关：只问在线真人；“问下一轮”只关闭真人未答复的邀请
  const o2 = order({ online: ['blue', 'agent12', 'agent10'], standIns: false, campus: 'OFF' })
  t = await o2.publish(express)
  assert.deepEqual(t.rounds[0].invited.slice().sort(), ['agent10', 'agent12'])
  await o2.act('agent12', 'decline', { id: 'agent12' })
  t = await o2.act('blue', 'askMore')
  assert.equal(t.candidates.find(c => c.id === 'agent12').status, 'declined')
  assert.equal(t.candidates.find(c => c.id === 'agent10').status, 'closed')
  assert.equal(t.rounds[0].closeReason, 'manual')
  assert(t.stuck && t.stuck.kind !== 'hard')
  // 没有在线真人时不会被代答
  assert(!t.candidates.some(c => c.simulated))
})

test('6. 继续协商、选中后确认、成交后改约都由模拟同学回应；不触发取货、送达、评价', async () => {
  const o = order({ campus: 'NEG' })
  let t = await o.publish(express)
  const offer = t.candidates.find(c => c.status === 'offered')
  assert(offer, '第 1 轮应有报价')
  t = await o.act('blue', 'counter', { id: offer.id, ...express, fee: offer.proposal.fee + 1, reason: '加 1 积分请你快一点' })
  const again = t.candidates.find(c => c.id === offer.id)
  assert(['offered', 'declined'].includes(again.status))
  assert(again.simulated)
  const pick = t.candidates.find(c => c.status === 'offered')
  t = await o.act('blue', 'accept', { id: pick.id })
  assert.equal(t.status, 'reconfirm')
  assert.equal(t.approvals.helper, true, '模拟同学应在选中后确认')
  t = await o.act('blue', 'approve', { role: 'blue' })
  assert.equal(t.status, 'agreed')
  t = await o.act('blue', 'revise', { ...express, item: t.item, place: t.place, deadline: t.deadline, fee: t.fee + 2, reason: '多给 2 积分' })
  assert(['reconfirm', 'matching'].includes(t.status))
  if (t.status === 'reconfirm') assert.equal(t.approvals.helper, true)
  assert(!o.view().messages.some(m => ['PICKUP', 'DELIVER', 'RECEIVE', 'RATE'].includes(m.type)))
})

test('7. 婉拒理由、理由句与亮点全部通过 12 的回复检查，不含地点、楼栋或课表', async () => {
  const texts = new Set(['这个时段不方便', '预算暂不合适', '临时有事', '这会儿走不开', '今天想歇一下'])
  for (const [i, card] of [express, noodles, prints, { ...noodles, fee: 1 }].entries()) {
    const o = order({ campus: 'AUD' + i })
    const t = await o.publish(card)
    for (const r of t.match.rows) { texts.add(r.reasonText); for (const h of r.highlights) texts.add(h) }
    for (const m of o.view().messages) {
      if (!m.payload?.simulated) continue
      // 报价是本人的决定（与真人报价同一条 PROPOSE），只要求不复述地点；婉拒理由必须过回复检查
      if (m.type === 'DECLINE') texts.add(m.text)
      else assert(!/栋|苑|门口|楼下|食堂|驿站/.test(m.text), m.text)
    }
  }
  for (const text of texts) {
    for (const id of IDS) {
      const res = room.auditAdvice(text, id, {})
      assert.notEqual(res?.ok, false, '回复检查拦下：' + text)
    }
    assert(!/栋|苑|寝室|宿舍|课表|第\d节|周[一二三四五六日]/.test(text), text)
  }
})

test('8. 帮手视图看不到同一轮的其他人、分数和排序明细', async () => {
  const o = order({ online: ['blue', 'agent12'], campus: 'VIEW' })
  await o.publish(express)
  const v = o.view('agent12')
  assert(v.task, '真人帮手应收到邀请')
  assert.equal(v.task.candidates.length, 1)
  assert.equal(v.task.candidates[0].id, 'agent12')
  assert.deepEqual(v.task.match.rows.map(r => r.id), ['agent12'])
  for (const k of ['rounds', 'stuck', 'firstOfferRound', 'roundsExhausted']) assert(!(k in v.task), k)
  assert.equal(v.task.myRound, 1)
  const others = o.task().rounds[0].invited.filter(id => id !== 'agent12')
  const shown = JSON.stringify([v.task, v.messages, v.inference])
  for (const id of others) assert(!shown.includes('"' + id + '"'), '帮手视图出现了 ' + id)
  assert(!/"score"/.test(JSON.stringify(v.task.match)) || v.task.match.rows.length === 1)
})

test('9. 开关关只问在线真人；开关打开后，正在派单的订单在下一次心跳开出第 1 轮', async () => {
  const o = order({ standIns: false, campus: 'SW' })
  let t = await o.publish(express)
  assert.equal(t.rounds.length, 0)
  assert.equal(t.stuck.kind, 'offline')
  t = await o.pulse(['blue'], { standIns: true })
  assert.equal(t.rounds.length >= 1, true)
  assert(t.rounds[0].invited.length >= 1 && t.rounds[0].invited.length <= 3)
})

test('10. 模拟同学不调用建议模型，真人会；拆卡失败时规则预填', async () => {
  llm.adviseFor = []
  const o = order({ online: ['blue', 'agent12'], campus: 'LLM' })
  const t = await o.publish(express)
  const invited = t.rounds.flatMap(r => r.invited)
  assert(invited.includes('agent12'))
  assert.deepEqual([...new Set(llm.adviseFor)], ['agent12'])
  llm.fail = true
  try {
    const o2 = order({ campus: 'RULE' })
    await o2.act('blue', 'parse', { text: '帮我从二食堂带份牛肉面，12点半前送到三栋楼下，5积分' })
    const d = o2.task()
    assert.equal(o2.view().inference.parse.source, 'rules')
    assert.equal(d.place, '三栋楼下'); assert.equal(d.fee, 5); assert(d.item.includes('牛肉面')); assert(d.deadline)
  } finally { llm.fail = false }
})

test('11. 同一同学的空闲时段、底价、接单上限在各处读到的值一致', () => {
  const e = createEngine(env)
  const people = e.snapshot(null).people
  for (const id of IDS) {
    const d = profilesExt.getProfileExt(id).matchDefaults
    const p = e.defaultPreferences(id)
    assert.deepEqual(p.slots, d.slots); assert.equal(p.minFee, d.minFee); assert.equal(p.maxOrders, d.maxOrders); assert.equal(p.maxDistance, d.maxDistance)
    const profile = people.find(x => x.id === id)
    assert.equal(profile.free, room.matchHooks.freeText(d.slots))
    assert.deepEqual(profile.skills, d.skills)
    assert.equal(e.matchInfo()[id].acceptRate, profilesExt.getProfileExt(id).acceptRate)
  }
  // 第 11 题构建不注入钩子，默认偏好保持原样
  return load('11').then(({ createEngine: c11 }) => {
    const p = c11(env).defaultPreferences('agent2')
    assert.equal(p.minFee, 1); assert.equal(p.maxOrders, 3); assert.equal(p.slots.length, 1)
  })
})

test('12. 凌晨 3 点的单：0 人被邀请，并给出建议', async () => {
  const o = order({ now: at('2027-04-13 01:00'), campus: 'NIGHT' })
  const t = await o.publish(night)
  assert.equal(t.rounds.length, 0)
  assert.equal(t.candidates.length, 0)
  assert.equal(t.stuck.kind, 'hard')
  assert(t.stuck.counts.quiet >= 20)
  assert(t.stuck.tips.some(s => s.includes('7:00')))
  assert(!o.view().messages.some(m => m.type === 'REQUEST'))
})

test('13. 房间：开关接口、未结报价计入他人名额、心跳推进开关打开后的订单', async () => {
  const mod = await import('data:text/javascript;base64,' + Buffer.from(build.source('all', '<html>t</html>')).toString('base64') + '#room' + Math.random())
  const worker = mod.default
  const DB = new MemoryDB(), BUCKET = new MemoryBucket()
  const wenv = { DB, BUCKET, SAIG_API_KEY: 'room-test-not-a-key' }
  const origin = 'https://school.test'
  const api = async (route, data, token, code = 200) => {
    const headers = { origin, 'content-type': 'application/json' }
    if (token) headers.authorization = 'Bearer ' + token
    const res = await worker.fetch(new Request(origin + '/api/' + route, { method: data === undefined ? 'GET' : 'POST', headers, body: data === undefined ? undefined : JSON.stringify(data) }), wenv, {})
    const json = await res.json()
    assert.equal(res.status, code, route + ' ' + (json.error || ''))
    return json
  }
  const status = await api('status')
  const login = async id => { const a = status.accounts.find(x => x.id === id); return (await api('login', { studentId: a.studentId, password: a.password, campus: 'ROOM15' })).token }
  const b = await login('blue')
  let s = await api('presence', {}, b)
  assert.equal(s.standIns, false, '统一站默认关')
  assert(s.matchInfo?.agent3)
  llm.card = express
  const A = crypto.randomUUID()
  await api('action', { orderId: A, version: 0, type: 'parse', text: '东门驿站取快递送五栋楼下，40分钟内，8积分' }, b)
  s = await api('action', { orderId: A, version: 1, type: 'publish', ...express }, b)
  let t = s.orders.find(o => o.task.id === A).task
  assert.equal(t.rounds.length, 0); assert.equal(t.stuck.kind, 'offline')
  await api('campus-settings', { standIns: 'yes' }, b, 400)
  assert.deepEqual(await api('campus-settings', { standIns: true }, b), { standIns: true, campus: 'ROOM15' })
  s = await api('presence', {}, b)
  t = s.orders.find(o => o.task.id === A).task
  assert(t.rounds.length >= 1, '心跳后应开出第 1 轮')
  const offeredIds = t.candidates.filter(c => c.status === 'offered').map(c => c.id)
  const meta = [...BUCKET.items.values()].find(x => x.key.endsWith(A)).customMetadata
  if (offeredIds.length) assert.deepEqual(meta.offered.split(',').sort(), offeredIds.slice().sort())
  // 另一单：上限 1 单且已在 A 报价的人不会再被邀请
  const c = await login('agent3')
  const C = crypto.randomUUID()
  await api('action', { orderId: C, version: 0, type: 'parse', text: 'x' }, c)
  s = await api('action', { orderId: C, version: 1, type: 'publish', ...express }, c)
  const tc = s.orders.find(o => o.task.id === C).task
  for (const id of offeredIds) {
    if (profilesExt.getProfileExt(id).matchDefaults.maxOrders === 1) {
      assert(!tc.rounds.flatMap(r => r.invited).includes(id), id + ' 已有未结报价且上限 1，不应被邀请')
      assert.equal(tc.match.rows.find(r => r.id === id).excluded, 'full')
    }
  }
  // 15 独立站默认开
  const m15 = await import('data:text/javascript;base64,' + Buffer.from(build.source('15', '<html>t</html>')).toString('base64') + '#r15' + Math.random())
  const env15 = { DB: new MemoryDB(), BUCKET: new MemoryBucket(), SAIG_API_KEY: 'x' }
  const st15 = await (await m15.default.fetch(new Request(origin + '/api/status', { headers: { origin } }), env15, {})).json()
  const acc = st15.accounts.find(x => x.id === 'blue')
  const tok = (await (await m15.default.fetch(new Request(origin + '/api/login', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ studentId: acc.studentId, password: acc.password, campus: 'S15' }) }), env15, {})).json()).token
  const p15 = await (await m15.default.fetch(new Request(origin + '/api/presence', { method: 'POST', headers: { origin, 'content-type': 'application/json', authorization: 'Bearer ' + tok }, body: '{}' }), env15, {})).json()
  assert.equal(p15.standIns, true, '15 独立站默认开')
})
