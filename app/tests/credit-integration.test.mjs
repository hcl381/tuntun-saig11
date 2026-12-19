// 用统一站构建产物走真实的登录、派单和互评。上游模型、D1、R2、时钟均在本机。
import test from 'node:test'
import assert from 'node:assert/strict'
import build from '../build-app.cjs'
import { MemoryDB } from './公网预验.mjs'
import { MemoryBucket } from './房间验收.mjs'

const source = build.source('all', '<html>test</html>')
const { default: worker } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
const card = { item: '东门驿站取一袋素描纸', place: '五栋楼下', deadline: '50分钟内', fee: 9 }
const origin = 'https://school.test'
const view = (state, id) => state.orders.find(o => o.task.id === id)
const row = (report, who, id) => report.people[who].rows.find(r => r.id === id)

async function school(t, ids = ['blue', 'agent10']) {
  let now = Date.parse('2028-04-13T11:20:00+08:00')
  t.mock.method(Date, 'now', () => now)
  t.mock.method(globalThis, 'fetch', async (_, req) => {
    const input = JSON.parse(JSON.parse(req.body).messages[1].content)
    const answer = input.profile ? { recommendation: 'offer', text: '我可以顺路带过去。', fee: card.fee } : card
    return Response.json({ id: crypto.randomUUID(), model: 'qwen4-max',
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(answer) } }] })
  })
  const bucket = new MemoryBucket()
  const env = { BUCKET: bucket, DB: new MemoryDB(), SAIG_API_KEY: 'test' }
  const tokens = {}
  async function api(route, who, data, code = 200) {
    const headers = { origin, 'content-type': 'application/json' }
    if (who) headers.authorization = 'Bearer ' + tokens[who]
    const res = await worker.fetch(new Request(origin + '/api/' + route, {
      headers, method: data ? 'POST' : 'GET', body: JSON.stringify(data)
    }), env, {})
    const json = await res.json()
    assert.equal(res.status, code, [route, who, data?.type, json.error].join(' '))
    assert.equal(res.headers.get('cache-control'), 'private, no-store')
    return json
  }
  const status = await api('status')
  async function login(id, campus = 'CREDIT', alias = id) {
    const { studentId, password } = status.accounts.find(x => x.id === id)
    tokens[alias] = (await api('login', null, { studentId, password, campus })).token
    if (id !== 'blue') {
      const { preferences } = await api('state', alias)
      await api('preferences', alias, { preferences: { ...preferences, slots: [], maxDistance: 5000, minFee: 1 } })
    }
  }
  for (const id of ids) await login(id)
  const state = (id = 'blue') => api('state', id)
  const credit = (id = 'blue') => api('credit', id)
  function order(helper = 'agent10') {
    const id = crypto.randomUUID()
    const entry = () => [...bucket.items.values()].find(x => x.key.endsWith(id))
    let version = 0
    async function act(who, type, fields) {
      const o = view(await api('action', who, { orderId: id, version, type, ...fields }), id)
      version = o.version
      return o
    }
    async function publish() {
      await act('blue', 'parse', { text: '东门驿站取素描纸，五栋楼下，50分钟内，9积分。' })
      return act('blue', 'publish', card)
    }
    async function agree(published) {
      if (!published) await publish()
      else version = published.version
      await act(helper, 'offer', { ...card, id: helper })
      await act('blue', 'accept', { id: helper })
      assert(!entry().customMetadata.credit)
      await act('blue', 'approve', { role: 'blue' })
      const o = await act(helper, 'approve', { role: 'helper' })
      assert.equal(o.task.status, 'agreed')
      return o
    }
    const pick = () => act(helper, 'pickup')
    const deliver = () => act(helper, 'deliver')
    async function finish() {
      await act('blue', 'receive')
      await act('blue', 'rate', { role: 'blue', stars: 3 })
      return act(helper, 'rate', { role: 'helper', stars: 4 })
    }
    return { id, entry, act, agree, publish, pick, deliver, finish }
  }
  return { api, state, credit, status, order, login, bucket, advance: ms => { now += ms } }
}

test('I1 双签写入信用摘要，送达计入，收到的星分别归属双方', async t => {
  const s = await school(t)
  const o = s.order()
  await o.agree()
  const rec = JSON.parse(decodeURIComponent(o.entry().customMetadata.credit))
  assert.equal(rec.a, Date.now())
  assert.equal(rec.v, null)
  const initial = await s.credit()
  assert(!row(initial, 'agent10', o.id))
  await o.pick()
  s.advance(185000)
  await o.deliver()
  const before = row(await s.credit(), 'agent10', o.id)
  assert.equal(before.kept, true)
  assert.equal(before.got, null)
  await o.finish()
  const report = await s.credit()
  assert.equal(row(report, 'agent10', o.id).got, 3)
  assert.equal(row(report, 'blue', o.id).got, 4)
  assert.equal(report.people.agent10.score, initial.people.agent10.score - 1)
  assert.equal((await s.state()).matchInfo.agent10.credit, report.people.agent10.score)
})

test('I2 同一对再快速送达，两个原因并列展示', async t => {
  const s = await school(t)
  for (const seconds of [185, 35]) {
    await s.api('presence', 'agent10', {})
    const o = s.order()
    await o.agree()
    await o.pick()
    s.advance(seconds * 1000)
    await o.deliver()
    const { creditVerdict } = await o.finish()
    assert.equal(creditVerdict.kept, seconds === 185)
    if (seconds === 35) for (const symbol of ['①', '②']) assert(creditVerdict.texts.some(x => x.includes(symbol)))
  }
})

test('I3 信用需要登录，只接受 GET，公开档案不出现信用字段', async t => {
  const s = await school(t)
  await s.api('credit', null, undefined, 401)
  await s.api('credit', 'blue', {}, 404)
  assert.doesNotMatch(JSON.stringify(s.status), /credit|newbie|matchInfo|dispatch/i)
  assert.equal((await s.credit()).counts.history, 200)
})

test('I4 档案和派单使用同一个分数，新人按 70 派单', async t => {
  const s = await school(t)
  const { matchInfo } = await s.state()
  const { people } = await s.credit()
  assert.equal(Object.keys(people).length, 24)
  assert(Object.values(people).some(p => p.newbie))
  for (const [id, p] of Object.entries(people)) {
    assert.equal(matchInfo[id].credit, p.dispatch)
    assert.equal(matchInfo[id].newbie, p.newbie)
    if (p.newbie) assert.equal(p.dispatch, 70)
  }
})

test('I5 仅改变一位同学收到的星，派单因子和名次随之改变', async t => {
  const s = await school(t, ['blue', 'agent1'])
  const first = s.order()
  await first.publish()
  const prefix = first.entry().key.slice(0, -first.id.length)
  // 相邻两笔往期摘要相隔 8 天，无重复刷单。只改变帮手收到的星。
  const ids = Array.from({ length: 40 }, () => crypto.randomUUID())
  async function ranking(stars) {
    for (const [i, id] of ids.entries()) {
      const v = Date.now() - (1 + 8 * i) * 86400000
      const rec = { id, src: 'l', o: 'agent3', h: 'agent1', a: v - 420000, v, d: v + 120000, f: 8, sh: stars, so: 5 }
      await s.bucket.put(prefix + id, '{}', { customMetadata: {
        revision: '1', audience: 'agent3,agent1', stage: 'done', credit: encodeURIComponent(JSON.stringify(rec))
      } })
    }
    const { people } = await s.credit()
    const { task } = await s.order().publish()
    for (const r of task.match.rows) assert.equal(r.factors.credit, people[r.id].dispatch)
    return task.match.rows.find(r => r.id === 'agent1')
  }
  const low = await ranking(1), high = await ranking(5)
  assert(high.score > low.score)
  assert(high.rank < low.rank, JSON.stringify([low.rank, high.rank]))
})

test('I6 信用计算只进入统一站构建', () => {
  for (const mode of ['11', '12', '15']) assert(!build.source(mode).includes('credit_'), mode)
  assert(build.source('all').includes('credit_install('))
})

test('I7 两笔并发送达互不覆盖，另一校园读不到', async t => {
  const s = await school(t, ['blue', 'agent10', 'agent2'])
  await s.login('blue', 'OTHER', 'other')
  const orders = [s.order(), s.order('agent2')]
  for (const o of orders) { await o.agree(); await o.pick() }
  s.advance(185000)
  await Promise.all(orders.map(o => o.deliver()))
  const [report, other] = await Promise.all([s.credit(), s.credit('other')])
  assert.equal(report.counts.live, 2)
  assert.equal(other.counts.live, 0)
  for (const o of orders) {
    assert.equal(JSON.parse(decodeURIComponent(o.entry().customMetadata.credit)).id, o.id)
    assert(row(report, 'blue', o.id).kept)
  }
})

test('I8 24 人可见、40 字截止文案，逐阶段元数据小于 2048 字节', async t => {
  const s = await school(t)
  const o = s.order()
  const writes = []
  const put = s.bucket.put.bind(s.bucket)
  s.bucket.put = async (key, text, opts) => {
    writes.push(opts.customMetadata)
    return put(key, text, opts)
  }
  await o.agree()
  const entry = o.entry()
  const order = JSON.parse(entry.text)
  const task = order.state.task
  for (const { id } of s.status.accounts) {
    if (id !== 'blue' && !task.candidates.some(c => c.id === id)) task.candidates.push({ id, status: 'closed' })
  }
  task.deadline = '约'.repeat(40)
  await put(entry.key, JSON.stringify(order), { customMetadata: entry.customMetadata })
  await o.pick()
  await o.deliver()
  await o.finish()
  const picked = writes.find(m => m.stage === 'picked')
  assert.equal(picked.audience.split(',').length, 24)
  assert.equal(JSON.parse(decodeURIComponent(picked.work)).deadline.length, 40)
  for (const meta of writes) {
    if (['agreed', 'picked', 'delivered', 'rating', 'done'].includes(meta.stage)) assert(meta.credit)
    assert(Buffer.byteLength(JSON.stringify(meta)) < 2048, meta.stage)
  }
})

test('I9 取货后停在原地，跨过截止即记一次违约，补送不重复记', async t => {
  const s = await school(t)
  const o = s.order()
  const before = (await s.credit()).people.agent10.late
  await o.agree()
  await o.pick()
  const rec = JSON.parse(decodeURIComponent(o.entry().customMetadata.credit))
  assert(rec.d > Date.now())
  s.advance(rec.d - Date.now() + 60000)
  const report = await s.credit()
  assert.equal(report.people.agent10.late, before + 1)
  assert.equal(row(report, 'agent10', o.id).done, 'undelivered')
  await o.deliver()
  const after = await s.credit()
  assert.equal(after.people.agent10.late, before + 1)
  assert.equal(row(after, 'agent10', o.id).done, 'late')
})

test('I10 普通发布、心跳补邀、签约租约路径可用，未选中者看不到结论', async t => {
  const s = await school(t, ['blue'])
  const o = s.order()
  assert.equal((await o.publish()).task.rounds.length, 0)
  await s.login('agent10')
  await s.login('agent2')
  await s.api('presence', 'blue', {})
  const pending = view(await s.state(), o.id)
  assert.deepEqual(pending.task.candidates.map(c => c.id).sort(), ['agent10', 'agent2'])
  await o.agree(pending)
  await o.pick()
  s.advance(185000)
  await o.deliver()
  for (const who of ['blue', 'agent10']) assert(view(await s.state(who), o.id).creditVerdict.kept)
  const third = view(await s.state('agent2'), o.id)
  assert(third)
  assert(!Object.hasOwn(third, 'creditVerdict'))
})

test('I11 双签未取货，截止前可改约，到截止后双方都不能用改约抹去违约', async t => {
  const s = await school(t)
  const o = s.order()
  const agreed = await o.agree()
  const revise = { ...card, deadline: '100分钟内', fee: 10, reason: '希望延后送达' }
  s.advance(agreed.task.deadlineAt - Date.now() - 1000)
  const proposal = await o.act('blue', 'revise', revise)
  assert.equal(proposal.task.status, 'reconfirm')
  await o.act('blue', 'approve', { role: 'blue' })
  const signed = await o.act('agent10', 'approve', { role: 'helper' })
  assert.equal(signed.task.status, 'agreed')
  assert(signed.task.deadlineAt > agreed.task.deadlineAt)
  s.advance(signed.task.deadlineAt - Date.now())
  const before = (await s.credit()).people.agent10
  assert.equal(before.rows.find(r => r.id === o.id).done, 'undelivered')
  for (const who of ['blue', 'agent10']) {
    const error = await s.api('action', who, { orderId: o.id, version: signed.version, type: 'revise',
      ...revise, deadline: '150分钟内', fee: 11 }, 409)
    assert.match(error.error, /截止.*改约/)
    assert.equal((await s.credit()).people.agent10.late, before.late)
    assert.equal(view(await s.state(), o.id).task.status, 'agreed')
    s.advance(1000)
  }
  await o.pick()
  await o.deliver()
  assert.equal((await s.credit()).people.agent10.late, before.late)
})

test('I12 上线前已签收的无摘要旧单补评两次都不追计，未签收旧单在签收时纳入', async t => {
  const s = await school(t)
  for (const signed of [true, false]) {
    await s.api('presence', 'agent10', {})
    const o = s.order()
    await o.agree()
    await o.pick()
    s.advance(185000)
    await o.deliver()
    if (signed) await o.act('blue', 'receive')
    const { key, text, customMetadata } = o.entry()
    const { credit, ...oldMetadata } = customMetadata
    assert(credit)
    await s.bucket.put(key, text, { customMetadata: oldMetadata })
    assert.equal(row(await s.credit(), 'agent10', o.id), undefined)
    if (!signed) await o.act('blue', 'receive')
    for (const [who, role] of [['blue', 'blue'], ['agent10', 'helper']]) {
      const current = await o.act(who, 'rate', { role, stars: 4 })
      assert.equal(Boolean(o.entry().customMetadata.credit), !signed)
      assert.equal(Boolean(current.creditVerdict), !signed)
      assert.equal(Boolean(row(await s.credit(), 'agent10', o.id)), !signed)
    }
  }
})
