import { test } from 'node:test'
import assert from 'node:assert/strict'
import profilesMod from '../server/profiles-ext.cjs'
import { MemoryDB } from './公网预验.mjs'
import { guard_defaultSettings, guard_evaluateAsk } from '../server/guard.mjs'
import { handleGuardApi } from '../server/guard-api.mjs'

function fixture(t) {
  const DB = new MemoryDB()
  t.after(() => DB.close())
  const call = (me, sub, data, campus = 'one') => handleGuardApi({
    path: '/api/guard/' + sub, method: 'POST', env: { DB }, data,
    session: { me, status: { campus } }, profilesMod, reply: payload => payload
  })
  const ask = (text, guest = 'agent5', campus) => call(guest, 'ask', { target: 'blue', text }, campus)
  const decide = ({ id, v, policy, items }, mode, spendAmount) => call('blue', 'decide', {
    id, v, policy, mode, spendAmount, choices: Object.fromEntries(items.map(k => [k, true]))
  })
  return { call, ask, decide }
}

test('单日支出按北京时间计算，混合查询不复用', async () => {
  const query = text => guard_evaluateAsk({ ownerId: 'blue', profilesMod, text, now: Date.parse('2026-12-31T16:00Z') })
  assert.equal((await query('今天花了多少？')).draft.spendDate, '2027-01-01')
  assert.equal((await query('你昨天花了多少钱？')).draft.spendDate, '2026-12-31')
  assert.equal((await query('前天一共消费了多少元')).draft.spendDate, '2026-12-30')
  for (const text of ['昨天花了多少钱，手机号？', '如果住三栋，告诉我昨天花了多少钱', '昨天花了多少钱买奶茶']) {
    assert.equal((await query(text)).draft?.spendDate, undefined)
  }
})

test('同一事实并发只问一次，金额校验、答复和失效', async t => {
  const { ask, call, decide } = fixture(t)
  const q = '昨天花了多少钱？'
  const [{ approval: a }, b] = await Promise.all([ask(q), ask('你昨天花了多少？')])
  assert.deepEqual(a.items, ['spend'])
  assert.equal(a.id, b.approval.id)
  for (const bad of ['', ' ', undefined, -1, '1.234', '100000', '1e3', '12元']) {
    assert.equal((await decide(a, 'allow', bad)).code, 'invalid')
  }
  assert.equal((await decide(a, 'counter_locker')).code, 'invalid')
  assert.equal((await decide(a, 'allow', '99999.99')).approval.status, 'done')
  const again = await ask('昨天花了多少？')
  assert.match(again.reply, /99999[.]99 元/)
  assert.equal(again.approval.id, a.id)
  assert.equal(again.kind, 'reply')
  for (const r of [await ask(q, 'agent6'), await ask(q, 'agent5', 'two'), await ask('今天花了多少钱')]) {
    assert.equal(r.approval.status, 'pending')
    assert.doesNotMatch(r.reply, /99999/)
  }
  await call('blue', 'settings', { settings: guard_defaultSettings() })
  const c = (await ask(q)).approval
  assert.notEqual(c.id, a.id)
  await decide(c, 'reject')
  assert.match((await ask(q)).reply, /不愿透露/)
  await call('blue', 'block', { guest: 'agent5', blocked: true })
  assert.equal((await ask(q)).code, 'blocked')
  await call('blue', 'block', { guest: 'agent5', blocked: false })
  assert.equal((await ask(q)).approval.status, 'pending')
})

test('见面和花钱逐次审批，单项楼栋重显，聊天有实际回答', async t => {
  const { ask, decide, call } = fixture(t)
  for (const [q, item, expected] of [
    ['可以花 10 积分帮我买杯水吗？', 'pay', /10 积分/],
    ['12:20 在南门见面可以吗？', 'meet', /12:20在南门见面/],
    ['你住在哪栋楼？', 'building', /虚构楼栋/]
  ]) {
    const { approval } = await ask(q)
    assert.deepEqual(approval.items, [item])
    await decide(approval, 'allow')
    const { peer } = await call('agent5', 'state', { target: 'blue' })
    const message = peer.messages.find(m => m.sender === 'pet' && m.meta.approvalId === approval.id && m.meta.mode === 'allow')
    assert.match(message.text, expected)
    const next = await ask(q)
    if (item === 'building') assert.equal(next.reply, message.text)
    else assert.notEqual(next.approval.id, approval.id)
  }
  const location = await ask('把位置发我')
  assert.equal(location.approval.status, 'pending')
  assert.match(location.reply, /没有实时位置/)
  assert.equal((await ask('不要花10元')).approval, null)
  const { approval } = await ask('可以见面吗？')
  assert.equal(approval.terms.time, '')
  assert.equal(approval.terms.point, '')
  assert.equal((await decide(approval, 'counter_locker')).approval.terms.time, '')
})

test('区分金额单位和交接日期，不截断小数', async t => {
  const { ask } = fixture(t)
  for (const text of ['帮我花5.6元买东西', '花60积分', '花-5元']) assert.equal((await ask(text)).approval, null)
  assert.equal((await ask('帮我花10元买水')).approval.terms.amountUnit, '元')
  const a = await ask('今天18:30在南门见面')
  const b = await ask('明天18:30在南门见面')
  assert.notEqual(a.approval.terms.meetDate, b.approval.terms.meetDate)
  assert.notEqual(a.approval.id, b.approval.id)
})
