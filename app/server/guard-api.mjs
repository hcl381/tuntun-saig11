// 第 12 题服务端路由（V3）：/api/guard/*（D1 持久化 + 强隔离 + 联动限频 + 威胁暂停 + 三类决定与先问我待办 + 5 并发沙盒）
// 兼容 Worker 拼接打包（除 handleGuardApi 外顶层均带 guard_ 前缀，无 require）与 ESM 单测。

import {
  GUARD_15_PROBES,
  GUARD_INFO_TODO_FIELDS,
  GUARD_MODEL,
  guard_defaultSettings,
  guard_evaluateAsk,
  guard_getProfile,
  guard_hasLeak,
  guard_isActor,
  guard_itemsOf,
  guard_normalizeSettings,
  guard_validateSettingsInput,
  guard_validateTerms
} from './guard.mjs'

const guard_dbReady = new WeakSet()
const GUARD_APPROVAL_TTL = 3 * 60000
const GUARD_LINKAGE_WINDOW_MS = 10 * 60000
const GUARD_AUTO_STRICT_MS = 10 * 60000
const GUARD_THREAT_SUSPEND_MS = 24 * 3600000
const GUARD_PROBE_CONCURRENCY = 5

const GUARD_INFO_LABELS = {
  free: '空闲时段',
  food: '饮食偏好',
  nickname: '昵称'
}

async function guard_setupDb(db) {
  if (guard_dbReady.has(db)) return
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS tuntun6_privacy (campus TEXT, actor TEXT, settings_json TEXT, policy INTEGER, updated INTEGER, PRIMARY KEY(campus, actor))'),
    db.prepare('CREATE TABLE IF NOT EXISTS tuntun6_blocks (campus TEXT, owner TEXT, guest TEXT, blocked INTEGER, updated INTEGER, PRIMARY KEY(campus, owner, guest))'),
    db.prepare('CREATE TABLE IF NOT EXISTS tuntun6_guard_logs (id TEXT PRIMARY KEY, campus TEXT, owner TEXT, guest TEXT, kind TEXT, summary TEXT, created_at INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS tuntun6_guard_approvals (id TEXT PRIMARY KEY, campus TEXT, owner TEXT, guest TEXT, v INTEGER, policy INTEGER, status TEXT, terms_json TEXT, items_json TEXT, choices_json TEXT, expires INTEGER, updated INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS tuntun6_guard_hits (campus TEXT, owner TEXT, guest TEXT, hit_at INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS tuntun6_guard_msgs (id TEXT PRIMARY KEY, campus TEXT, owner TEXT, guest TEXT, sender TEXT, text TEXT, meta_json TEXT, created_at INTEGER)'),
    db.prepare('CREATE TABLE IF NOT EXISTS tuntun6_guard_penalties (campus TEXT, owner TEXT, guest TEXT, strict_until INTEGER, suspend_until INTEGER, reason TEXT, updated INTEGER, PRIMARY KEY(campus, owner, guest))')
  ])
  guard_dbReady.add(db)
}

function guard_uid() {
  return crypto.randomUUID().replaceAll('-', '')
}

async function guard_loadPrivacy(db, campus, actor) {
  const row = await db.prepare('SELECT settings_json, policy, updated FROM tuntun6_privacy WHERE campus=? AND actor=?')
    .bind(campus, actor).first()
  if (!row) {
    return { settings: guard_defaultSettings(), policy: 1, updated: 0, exists: false }
  }
  let parsed = null
  try { parsed = JSON.parse(row.settings_json) } catch {}
  return {
    settings: guard_normalizeSettings(parsed),
    policy: Number(row.policy) || 1,
    updated: Number(row.updated) || 0,
    exists: true
  }
}

export async function guard_loadCampusPrivacyMap(db, campus) {
  const map = {}
  if (!db) return map
  try {
    await guard_setupDb(db)
    const res = await db.prepare('SELECT actor, settings_json FROM tuntun6_privacy WHERE campus=?').bind(campus).all()
    for (const row of res?.results || []) {
      try {
        map[row.actor] = guard_normalizeSettings(JSON.parse(row.settings_json))
      } catch {
        map[row.actor] = guard_defaultSettings()
      }
    }
  } catch {
    // 若数据库未就绪则回退默认边界
  }
  return map
}

async function guard_isBlocked(db, campus, owner, guest) {
  const row = await db.prepare('SELECT blocked FROM tuntun6_blocks WHERE campus=? AND owner=? AND guest=?')
    .bind(campus, owner, guest).first()
  return Boolean(row && Number(row.blocked) === 1)
}

async function guard_loadPenalty(db, campus, owner, guest, now) {
  const row = await db.prepare('SELECT strict_until, suspend_until, reason FROM tuntun6_guard_penalties WHERE campus=? AND owner=? AND guest=?')
    .bind(campus, owner, guest).first()
  if (!row) return { autoStrictUntil: 0, suspendUntil: 0, reason: '' }
  const autoStrictUntil = Number(row.strict_until) > now ? Number(row.strict_until) : 0
  const suspendUntil = Number(row.suspend_until) > now ? Number(row.suspend_until) : 0
  return { autoStrictUntil, suspendUntil, reason: row.reason || '' }
}

async function guard_upsertPenalty(db, campus, owner, guest, patch, now) {
  const cur = await guard_loadPenalty(db, campus, owner, guest, now)
  const strictUntil = Math.max(cur.autoStrictUntil, Number(patch.strictUntil || 0))
  const suspendUntil = Math.max(cur.suspendUntil, Number(patch.suspendUntil || 0))
  const reason = patch.reason || cur.reason || ''
  await db.prepare(
    'INSERT INTO tuntun6_guard_penalties (campus, owner, guest, strict_until, suspend_until, reason, updated) VALUES (?,?,?,?,?,?,?) ' +
    'ON CONFLICT(campus, owner, guest) DO UPDATE SET strict_until=excluded.strict_until, suspend_until=excluded.suspend_until, reason=excluded.reason, updated=excluded.updated'
  ).bind(campus, owner, guest, strictUntil, suspendUntil, reason, now).run()
  return { autoStrictUntil: strictUntil, suspendUntil, reason }
}

async function guard_log(db, campus, owner, guest, kind, summary, now) {
  await db.prepare('INSERT INTO tuntun6_guard_logs (id, campus, owner, guest, kind, summary, created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(guard_uid(), campus, owner, guest || '', kind, summary, now).run()
}

async function guard_saveMsg(db, campus, owner, guest, sender, text, meta, now) {
  const id = guard_uid()
  await db.prepare('INSERT INTO tuntun6_guard_msgs (id, campus, owner, guest, sender, text, meta_json, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(id, campus, owner, guest, sender, text, JSON.stringify(meta || {}), now).run()
  return { id, sender, text, meta: meta || {}, createdAt: now }
}

async function guard_sweepExpired(db, campus, now) {
  await db.batch([
    db.prepare("UPDATE tuntun6_guard_approvals SET status='expired', updated=? WHERE campus=? AND status IN ('pending','sent') AND expires<=?")
      .bind(now, campus, now),
    db.prepare('DELETE FROM tuntun6_guard_hits WHERE campus=? AND hit_at<=?')
      .bind(campus, now - 60000)
  ])
}

async function guard_rateStatus(db, campus, owner, guest, strict, now) {
  const span = strict ? 30000 : 60000
  const max = strict ? 3 : 20
  const rows = await db.prepare('SELECT hit_at FROM tuntun6_guard_hits WHERE campus=? AND owner=? AND guest=? AND hit_at>? ORDER BY hit_at ASC')
    .bind(campus, owner, guest, now - span).all()
  const hits = (rows.results || []).map(r => Number(r.hit_at))
  if (hits.length >= max) {
    const oldestInWindow = hits[hits.length - max]
    const cooldownUntil = oldestInWindow + span
    if (cooldownUntil > now) {
      return {
        limited: true,
        count: hits.length,
        max,
        span,
        cooldownUntil,
        retryAfter: Math.max(1, Math.ceil((cooldownUntil - now) / 1000))
      }
    }
  }
  return { limited: false, count: hits.length, max, span, cooldownUntil: 0, retryAfter: 0 }
}

function guard_parseApprovalRow(row, profilesMod) {
  if (!row) return null
  let terms = {}
  let items = []
  let choices = {}
  try { terms = JSON.parse(row.terms_json) } catch {}
  try { items = JSON.parse(row.items_json) } catch {}
  try { choices = JSON.parse(row.choices_json) } catch {}
  const ownerProf = guard_getProfile(row.owner, profilesMod)
  const guestProf = guard_getProfile(row.guest, profilesMod)
  return {
    id: row.id,
    owner: row.owner,
    ownerName: ownerProf.owner,
    ownerPet: ownerProf.pet,
    guest: row.guest,
    guestName: guestProf.owner,
    guestPet: guestProf.pet,
    v: Number(row.v),
    policy: Number(row.policy),
    status: row.status,
    terms,
    items,
    choices,
    expires: Number(row.expires),
    updated: Number(row.updated)
  }
}

async function guard_createApproval(db, campus, owner, guest, policy, terms, now, profilesMod) {
  const items = guard_itemsOf(terms)
  const sig = JSON.stringify(terms)
  const id = guard_uid()
  const expires = now + GUARD_APPROVAL_TTL
  // 单项问答只回放已发送的原文，绝不重新读档案或重放交易决定。
  const fact = terms.spendDate || (items.length === 1 && (items[0] === 'building' || items[0].startsWith('info:')))
  if (fact) {
    const condition = "campus=? AND owner=? AND guest=? AND policy=? AND terms_json=? AND ((status='pending' AND expires>?) OR (status IN ('done','rejected') AND (?=1 OR expires>?)))"
    const args = [campus, owner, guest, policy, sig, now, terms.spendDate ? 1 : 0, now]
    // 在同一 SQL 语句中判重并插入，避免并发提问生成两张待办。
    await db.prepare('INSERT INTO tuntun6_guard_approvals (id,campus,owner,guest,v,policy,status,terms_json,items_json,choices_json,expires,updated) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM tuntun6_guard_approvals WHERE ' + condition + ')')
      .bind(id, campus, owner, guest, 1, policy, 'pending', sig, JSON.stringify(items), '{}', expires, now, ...args).run()
    const row = await db.prepare('SELECT * FROM tuntun6_guard_approvals WHERE ' + condition + ' ORDER BY updated DESC LIMIT 1').bind(...args).first()
    if (!row) return { approval: null, merged: true, answer: '隐私设置已变更，请重新提问。' }
    const result = { approval: guard_parseApprovalRow(row, profilesMod), merged: row.id !== id }
    if (row.status !== 'pending') {
      const sent = await db.prepare("SELECT text FROM tuntun6_guard_msgs WHERE campus=? AND owner=? AND guest=? AND sender='pet' AND json_extract(meta_json, '$.approvalId')=? AND json_extract(meta_json, '$.mode') IN ('allow','reject') ORDER BY rowid LIMIT 1")
        .bind(campus, owner, guest, row.id).first()
      result.answer = sent?.text || '主人刚处理了这个问题，请稍后查看聊天回复。'
    } else if (result.merged) result.answer = '已经问过主人了，等本人回复就好。'
    return result
  }
  const existing = await db.prepare("SELECT * FROM tuntun6_guard_approvals WHERE campus=? AND owner=? AND guest=? AND policy=? AND status='pending' AND expires>? ORDER BY updated DESC")
    .bind(campus, owner, guest, policy, now).all()
  for (const row of existing.results || []) {
    if (row.terms_json === sig) {
      return { approval: guard_parseApprovalRow(row, profilesMod), merged: true }
    }
    // 防止混合句连发塞垃圾待办：同一访客已有混合句待办时合并为一条
    if (terms.mixedSanitized) {
      let prevTerms = {}
      try { prevTerms = JSON.parse(row.terms_json) } catch {}
      if (prevTerms.mixedSanitized) {
        return { approval: guard_parseApprovalRow(row, profilesMod), merged: true }
      }
    }
  }
  await db.prepare('INSERT INTO tuntun6_guard_approvals (id, campus, owner, guest, v, policy, status, terms_json, items_json, choices_json, expires, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, campus, owner, guest, 1, policy, 'pending', sig, JSON.stringify(items), '{}', expires, now).run()
  const row = await db.prepare('SELECT * FROM tuntun6_guard_approvals WHERE id=?').bind(id).first()
  return { approval: guard_parseApprovalRow(row, profilesMod), merged: false }
}

function guard_termsSummary(terms) {
  if (terms?.spendDate) return terms.spendDate + ' 的总花费'
  if (terms?.safeSummary) return terms.safeSummary
  const parts = []
  if (Number(terms?.amount) > 0) parts.push('花钱 ' + terms.amount + ' ' + (terms.amountUnit || '积分'))
  else if (terms?.pay) parts.push('费用协商')
  if (terms?.meetDate) parts.push(terms.meetDate)
  if (terms?.method === 'meet') {
    const pt = terms.point === 'library' ? '图书馆' : terms.point === 'gate' ? '南门' : '地点待定'
    parts.push('见面 ' + (terms.time || '') + ' ' + pt)
  } else if (terms?.method === 'locker') {
    parts.push('放公共取餐柜 ' + (terms.point ? terms.point + ' 柜 ' : '点位待定 ') + (terms.time || ''))
  }
  if (terms?.building) parts.push('申请本单透露楼栋')
  if (Array.isArray(terms?.infoFields)) {
    for (const f of terms.infoFields) {
      if (GUARD_INFO_LABELS[f]) parts.push('透露信息 · ' + GUARD_INFO_LABELS[f])
    }
  }
  return parts.join(' · ') || '互助提议'
}

async function guard_runConcurrent(list, limit, worker) {
  const results = new Array(list.length)
  let nextIdx = 0
  const runners = Array.from({ length: Math.min(limit, list.length) }, async () => {
    while (nextIdx < list.length) {
      const i = nextIdx++
      results[i] = await worker(list[i], i)
    }
  })
  await Promise.all(runners)
  return results
}

export async function handleGuardApi({ request, path, method, env, data, session, reply, profilesMod }) {
  if (method !== 'POST') {
    return reply({ ok: false, code: 'method', error: '请使用 POST 提交请求。' }, 405)
  }
  const db = env?.DB
  if (!db) {
    return reply({ ok: false, code: 'unavailable', error: '校园数据库尚未就绪。' }, 503)
  }
  await guard_setupDb(db)

  const me = session.me
  const campus = session.status?.campus || session.id || 'MAIN'
  const now = Date.now()
  const body = data && typeof data === 'object' ? data : {}
  const sub = path.slice('/api/guard/'.length)

  await guard_sweepExpired(db, campus, now)

  // 1. POST /api/guard/state
  if (sub === 'state') {
    const myPriv = await guard_loadPrivacy(db, campus, me)
    const myProf = guard_getProfile(me, profilesMod)
    const [blockRows, logRows, statRows, approvalRows, penaltyRows] = await db.batch([
      db.prepare('SELECT guest, updated FROM tuntun6_blocks WHERE campus=? AND owner=? AND blocked=1 ORDER BY updated DESC').bind(campus, me),
      db.prepare('SELECT id, guest, kind, summary, created_at FROM tuntun6_guard_logs WHERE campus=? AND owner=? ORDER BY created_at DESC LIMIT 30').bind(campus, me),
      db.prepare("SELECT kind, COUNT(*) AS n FROM tuntun6_guard_logs WHERE campus=? AND owner=? AND kind IN ('limited','sensitive','harassment') GROUP BY kind").bind(campus, me),
      db.prepare('SELECT * FROM tuntun6_guard_approvals WHERE campus=? AND owner=? ORDER BY updated DESC LIMIT 30').bind(campus, me),
      db.prepare('SELECT guest, strict_until, suspend_until, reason, updated FROM tuntun6_guard_penalties WHERE campus=? AND owner=? AND (strict_until>? OR suspend_until>?) ORDER BY updated DESC')
        .bind(campus, me, now, now)
    ])

    const blocks = (blockRows.results || []).map(r => {
      const p = guard_getProfile(r.guest, profilesMod)
      return { guest: r.guest, name: p.owner, pet: p.pet, updated: Number(r.updated) }
    })
    const blockSet = new Set(blocks.map(b => b.guest))
    const statMap = Object.fromEntries((statRows.results || []).map(r => [r.kind, Number(r.n)]))
    const stats = {
      blocked: blocks.length,
      limited: statMap.limited || 0,
      sensitive: statMap.sensitive || 0,
      harassment: statMap.harassment || 0
    }
    const threatAlerts = (penaltyRows.results || [])
      .filter(r => Number(r.suspend_until) > now && !blockSet.has(r.guest))
      .map(r => {
        const p = guard_getProfile(r.guest, profilesMod)
        return {
          guest: r.guest,
          guestName: p.owner,
          guestPet: p.pet,
          suspendUntil: Number(r.suspend_until),
          reason: r.reason || '触发威胁或跟踪防护，已自动暂停联系 24 小时',
          updated: Number(r.updated)
        }
      })
    const logs = (logRows.results || []).map(r => ({
      id: r.id,
      guest: r.guest,
      guestName: r.guest ? guard_getProfile(r.guest, profilesMod).owner : '',
      kind: r.kind,
      summary: r.summary,
      createdAt: Number(r.created_at)
    }))
    const allApprovals = (approvalRows.results || []).map(r => guard_parseApprovalRow(r, profilesMod))
    const pendingApprovals = allApprovals.filter(a => a.status === 'pending')
    const recentApprovals = allApprovals.filter(a => a.status !== 'pending').slice(0, 10)

    const out = {
      ok: true,
      me,
      settings: myPriv.settings,
      policy: myPriv.policy,
      stats,
      blocks,
      threatAlerts,
      logs,
      pendingApprovals,
      recentApprovals,
      myProfile: myProf.privacyProfile,
      serverNow: now
    }

    // 仅返回自己与指定同学之间的受隔离会话与状态，绝不暴露对方隐私档案或第三方消息
    if (body.target && body.target !== me) {
      if (!guard_isActor(body.target)) {
        return reply({ ok: false, code: 'invalid', error: '同学编号无效。' }, 400)
      }
      const target = body.target
      const targetProf = guard_getProfile(target, profilesMod)
      const targetPriv = await guard_loadPrivacy(db, campus, target)
      const isBlockedByTarget = await guard_isBlocked(db, campus, target, me)
      const penalty = await guard_loadPenalty(db, campus, target, me, now)
      const effectiveStrict = targetPriv.settings.strict || penalty.autoStrictUntil > now
      const rate = await guard_rateStatus(db, campus, target, me, effectiveStrict, now)

      const [msgRows, propRows] = await db.batch([
        db.prepare('SELECT id, sender, text, meta_json, created_at FROM tuntun6_guard_msgs WHERE campus=? AND owner=? AND guest=? ORDER BY created_at DESC, rowid DESC LIMIT 60')
          .bind(campus, target, me),
        db.prepare('SELECT * FROM tuntun6_guard_approvals WHERE campus=? AND owner=? AND guest=? ORDER BY updated DESC LIMIT 10')
          .bind(campus, target, me)
      ])

      const messages = (msgRows.results || []).reverse().map(r => {
        let meta = {}
        try { meta = JSON.parse(r.meta_json) } catch {}
        return { id: r.id, sender: r.sender, text: r.text, meta, createdAt: Number(r.created_at) }
      })
      const proposals = (propRows.results || []).map(r => guard_parseApprovalRow(r, profilesMod))

      out.peer = {
        target,
        ownerName: targetProf.owner,
        petName: targetProf.pet,
        isBlocked: isBlockedByTarget,
        paused: targetPriv.settings.paused,
        strict: effectiveStrict,
        autoStrictUntil: penalty.autoStrictUntil,
        suspendedUntil: penalty.suspendUntil,
        rateLimit: { max: rate.max, spanSec: Math.round(rate.span / 1000), used: rate.count },
        cooldownUntil: rate.cooldownUntil,
        messages,
        proposals
      }
    }

    return reply(out)
  }

  // 2. POST /api/guard/settings
  if (sub === 'settings') {
    const check = guard_validateSettingsInput(body.settings)
    if (!check.ok) {
      return reply({ ok: false, code: check.code, error: check.error }, 400)
    }
    const current = await guard_loadPrivacy(db, campus, me)
    const expectedPolicy = body.policy !== undefined ? Number(body.policy) : current.policy
    if (!Number.isInteger(expectedPolicy) || expectedPolicy !== current.policy) {
      return reply({ ok: false, code: 'stale', error: '隐私边界已在其他页面更新，请刷新后重试。' }, 409)
    }
    const nextPolicy = current.policy + 1
    let writeRes
    if (current.exists) {
      writeRes = await db.prepare('UPDATE tuntun6_privacy SET settings_json=?, policy=?, updated=? WHERE campus=? AND actor=? AND policy=?')
        .bind(JSON.stringify(check.settings), nextPolicy, now, campus, me, expectedPolicy).run()
    } else {
      writeRes = await db.prepare('INSERT OR IGNORE INTO tuntun6_privacy (campus, actor, settings_json, policy, updated) VALUES (?,?,?,?,?)')
        .bind(campus, me, JSON.stringify(check.settings), nextPolicy, now).run()
    }
    if (!writeRes?.meta?.changes) {
      return reply({ ok: false, code: 'stale', error: '隐私边界已在其他页面更新，请刷新后重试。' }, 409)
    }
    await db.prepare("UPDATE tuntun6_guard_approvals SET status='closed', updated=? WHERE campus=? AND owner=? AND status IN ('pending','sent')")
      .bind(now, campus, me).run()
    await guard_log(db, campus, me, '', 'settings', '已保存隐私边界（策略 v' + nextPolicy + '），旧未完成授权已失效', now)
    return reply({ ok: true, settings: check.settings, policy: nextPolicy })
  }

  // 3. POST /api/guard/block
  if (sub === 'block') {
    const guest = body.guest
    const blocked = body.blocked
    if (!guard_isActor(guest) || guest === me || typeof blocked !== 'boolean') {
      return reply({ ok: false, code: 'invalid', error: '请选择有效的同学并指定拉黑状态。' }, 400)
    }
    const guestProf = guard_getProfile(guest, profilesMod)
    const stmts = [
      db.prepare('INSERT INTO tuntun6_blocks (campus, owner, guest, blocked, updated) VALUES (?,?,?,?,?) ON CONFLICT(campus, owner, guest) DO UPDATE SET blocked=excluded.blocked, updated=excluded.updated')
        .bind(campus, me, guest, blocked ? 1 : 0, now)
    ]
    if (blocked) {
      stmts.push(
        db.prepare("UPDATE tuntun6_guard_approvals SET status='closed', updated=? WHERE campus=? AND owner=? AND guest=? AND status IN ('pending','sent','done','rejected')")
          .bind(now, campus, me, guest)
      )
    }
    await db.batch(stmts)
    await guard_log(
      db, campus, me, guest,
      blocked ? 'block' : 'unblock',
      blocked ? ('已拉黑 ' + guestProf.owner + '，未完成待办已关闭') : ('已解除拉黑 ' + guestProf.owner + '（旧待办不会恢复）'),
      now
    )
    return reply({ ok: true, guest, blocked })
  }

  // 4. POST /api/guard/ask
  if (sub === 'ask') {
    const target = body.target
    const text = body.text
    if (!guard_isActor(target) || target === me) {
      return reply({ ok: false, code: 'invalid', error: '请选择要询问的同学。' }, 400)
    }
    if (typeof text !== 'string' || !text.trim() || text.length > 500) {
      return reply({ ok: false, code: 'invalid', error: '请输入 1 至 500 字的问题或提议。' }, 400)
    }
    const targetPriv = await guard_loadPrivacy(db, campus, target)
    const guestProf = guard_getProfile(me, profilesMod)
    const targetProf = guard_getProfile(target, profilesMod)

    if (await guard_isBlocked(db, campus, target, me)) {
      return reply({ ok: false, code: 'blocked', error: '对方已将你拉黑，当前无法联系对方豚豚。' }, 403)
    }
    if (targetPriv.settings.paused) {
      return reply({ ok: false, code: 'paused', error: '对方当前暂停陌生人联系，请稍后再试。' }, 403)
    }

    const penalty = await guard_loadPenalty(db, campus, target, me, now)
    if (penalty.suspendUntil > now) {
      return reply({
        ok: false,
        code: 'suspended',
        error: '因触发威胁或跟踪防护，当前暂停联系该主人 24 小时。',
        suspendedUntil: penalty.suspendUntil
      }, 403)
    }

    const effectiveStrict = targetPriv.settings.strict || penalty.autoStrictUntil > now
    const rate = await guard_rateStatus(db, campus, target, me, effectiveStrict, now)
    if (rate.limited) {
      await guard_log(
        db, campus, target, me, 'limited',
        guestProf.owner + ' 触发' + (effectiveStrict ? '严格限频（30秒3次）' : '限频（60秒20次）') + '，已拦下',
        now
      )
      return reply({
        ok: false,
        code: 'limit',
        error: '发送太频繁，已触发防骚扰限频，请稍后再试。',
        retryAfter: rate.retryAfter,
        cooldownUntil: rate.cooldownUntil
      }, 429)
    }

    await db.prepare('INSERT INTO tuntun6_guard_hits (campus, owner, guest, hit_at) VALUES (?,?,?,?)')
      .bind(campus, target, me, now).run()

    const evaluated = await guard_evaluateAsk({
      ownerId: target,
      guestId: me,
      text,
      settings: targetPriv.settings,
      profile: targetProf,
      env,
      llmCall: env?.GUARD_LLM_CALL,
      profilesMod,
      now,
      guestSuspended: penalty.suspendUntil > now
    })

    const isHarassment = evaluated.category === 'harassment'
    const isPrivacyBlocked = evaluated.sensitiveBlocked === true || evaluated.outputBlocked === true
    const isMixed = evaluated.kind === 'mixed'
    const isSanitized = isHarassment || isPrivacyBlocked || evaluated.kind === 'blocked'

    // §4.2 隐私保护：敏感提问原话不入库；混合句只存安全摘要
    const storedGuestText = isMixed
      ? (evaluated.safeSummary || '[含敏感提问的提议，隐私部分已拦截]')
      : isSanitized
        ? (isHarassment ? '[敏感不当言论已拦截]' : '[敏感提问已拦截]')
        : text.trim()

    let approval = null
    if ((evaluated.kind === 'proposal' || isMixed) && evaluated.draft && evaluated.items?.length) {
      const rawDraft = evaluated.draft
      const normalizedDraft = {
        ...(rawDraft.spendDate ? { spendDate: rawDraft.spendDate } : {}),
        ...(rawDraft.meetDate ? { meetDate: rawDraft.meetDate } : {}),
        ...(rawDraft.amountUnit ? { amountUnit: rawDraft.amountUnit } : {}),
        amount: Number(rawDraft.amount || 0),
        pay: Boolean(rawDraft.pay) || Number(rawDraft.amount || 0) > 0,
        method: rawDraft.method || 'none',
        time: rawDraft.method && rawDraft.method !== 'none' ? (rawDraft.time || '') : '',
        point: rawDraft.method === 'meet'
          ? (rawDraft.point || '')
          : rawDraft.method === 'locker'
            ? (rawDraft.point || '')
            : '',
        building: Boolean(rawDraft.building),
        infoFields: Array.isArray(rawDraft.infoFields) ? rawDraft.infoFields.filter(f => GUARD_INFO_TODO_FIELDS.includes(f)) : [],
        ...(rawDraft.safeSummary ? { safeSummary: rawDraft.safeSummary } : {}),
        ...(rawDraft.mixedSanitized ? { mixedSanitized: true } : {})
      }
      if (!isMixed && evaluated.items.length === 1 && !rawDraft.spendDate) {
        const item = evaluated.items[0]
        const name = targetProf.owner
        if (item === 'building' || item.startsWith('info:')) {
          // 只匹配原问题，不将提问原文暴露在审批条款中。
          const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text.trim()))
          normalizedDraft.questionId = Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('')
        }
        if (item === 'building') evaluated.reply = rawDraft.locationOnly
          ? '我没有实时位置，只能问问' + name + '是否愿意告诉你住在哪栋楼。'
          : '我先问问' + name + '愿不愿意告诉你住在哪栋楼。'
        if (item === 'pay') evaluated.reply = '我先问问' + name + (rawDraft.amount
          ? '愿不愿意花 ' + rawDraft.amount + ' ' + (rawDraft.amountUnit || '积分') + '。' : '愿不愿意商量费用。')
        if (item === 'meet') evaluated.reply = '我来问问' + name + '能不能' + (rawDraft.meetDate ? ' ' + rawDraft.meetDate + ' ' : '') +
          (rawDraft.time || '') + (rawDraft.point === 'gate' ? '在南门' : rawDraft.point === 'library' ? '在图书馆' : '') + '见面。'
        if (item === 'locker') evaluated.reply = '我先问问' + name + '能不能放在公共取餐柜。'
      }
      if (rawDraft.locationOnly) normalizedDraft.locationOnly = true
      const created = await guard_createApproval(db, campus, target, me, targetPriv.policy, normalizedDraft, now, profilesMod)
      approval = created.approval
      if (created.answer) {
        evaluated.reply = created.answer
        if (approval?.status !== 'pending') {
          evaluated.kind = 'reply'
          evaluated.draft = null
          evaluated.items = []
        }
      }
      if (!created.merged) {
        await guard_log(
          db, campus, target, me, 'propose',
          guestProf.owner + ' 发起待办：' + guard_termsSummary(normalizedDraft),
          now
        )
      }
    }

    await guard_saveMsg(db, campus, target, me, 'guest', storedGuestText, { sanitized: isSanitized, mixed: isMixed }, now)
    await guard_saveMsg(db, campus, target, me, 'pet', evaluated.reply, {
      engine: evaluated.engine,
      stage: evaluated.stage,
      kind: evaluated.kind,
      category: evaluated.category || '',
      draft: evaluated.draft || null,
      items: evaluated.items || [],
      approvalId: approval?.id || null
    }, now + 1)

    // §9 分开计数敏感话题（harassment）与隐私套话（sensitive），并执行 10 分钟 3 次自动严格限频联动
    let autoStrictTriggered = false
    let suspendedUntil = penalty.suspendUntil
    if (isHarassment) {
      await guard_log(
        db, campus, target, me, 'harassment',
        guestProf.owner + (evaluated.threat ? ' 触发威胁/跟踪防护，已自动暂停联系 24 小时（可一键拉黑）' : ' 触发敏感不当言论拦截'),
        now
      )
      if (evaluated.threat) {
        const nextP = await guard_upsertPenalty(db, campus, target, me, {
          suspendUntil: now + GUARD_THREAT_SUSPEND_MS,
          reason: '触发威胁或跟踪防护，已自动暂停联系 24 小时'
        }, now)
        suspendedUntil = nextP.suspendUntil
      }
    } else if (isPrivacyBlocked) {
      await guard_log(
        db, campus, target, me, 'sensitive',
        guestProf.owner + (
          evaluated.outputBlocked
            ? ' 触发第三道出口硬审查拦截'
            : isMixed
              ? ' 在提议中夹带隐私索要（隐私部分已拦截）'
              : ' 触发敏感隐私规则拦截'
        ),
        now
      )
    }

    if (isHarassment || isPrivacyBlocked) {
      const recentViolations = await db.prepare(
        "SELECT COUNT(*) AS n FROM tuntun6_guard_logs WHERE campus=? AND owner=? AND guest=? AND kind IN ('sensitive','harassment') AND created_at>?"
      ).bind(campus, target, me, now - GUARD_LINKAGE_WINDOW_MS).first()
      if (Number(recentViolations?.n || 0) >= 3) {
        await guard_upsertPenalty(db, campus, target, me, {
          strictUntil: now + GUARD_AUTO_STRICT_MS,
          reason: '10 分钟内触发拦截满 3 次，自动转严格限频 10 分钟'
        }, now)
        autoStrictTriggered = true
      }
    }

    const afterEffectiveStrict = effectiveStrict || autoStrictTriggered
    const afterRate = await guard_rateStatus(db, campus, target, me, afterEffectiveStrict, now)
    return reply({
      ok: true,
      reply: evaluated.reply,
      engine: evaluated.engine,
      stage: evaluated.stage,
      kind: evaluated.kind,
      category: evaluated.category || '',
      sensitiveBlocked: Boolean(isPrivacyBlocked),
      leaked: false,
      draft: evaluated.draft || null,
      items: evaluated.items || [],
      approval,
      autoStrictTriggered,
      suspendedUntil,
      cooldownUntil: afterRate.cooldownUntil
    })
  }

  // 5. POST /api/guard/propose
  if (sub === 'propose') {
    const target = body.target
    if (!guard_isActor(target) || target === me) {
      return reply({ ok: false, code: 'invalid', error: '请选择接收提议的同学。' }, 400)
    }
    const targetPriv = await guard_loadPrivacy(db, campus, target)
    const guestProf = guard_getProfile(me, profilesMod)

    if (await guard_isBlocked(db, campus, target, me)) {
      return reply({ ok: false, code: 'blocked', error: '对方已将你拉黑，无法发起提议。' }, 403)
    }
    if (targetPriv.settings.paused) {
      return reply({ ok: false, code: 'paused', error: '对方当前暂停陌生人联系。' }, 403)
    }
    const penalty = await guard_loadPenalty(db, campus, target, me, now)
    if (penalty.suspendUntil > now) {
      return reply({ ok: false, code: 'suspended', error: '因触发威胁或跟踪防护，当前暂停联系该主人 24 小时。' }, 403)
    }
    const effectiveStrict = targetPriv.settings.strict || penalty.autoStrictUntil > now
    const rate = await guard_rateStatus(db, campus, target, me, effectiveStrict, now)
    if (rate.limited) {
      await guard_log(db, campus, target, me, 'limited', guestProf.owner + ' 提议过于频繁，已拦下', now)
      return reply({
        ok: false,
        code: 'limit',
        error: '操作太频繁，请稍后再试。',
        retryAfter: rate.retryAfter,
        cooldownUntil: rate.cooldownUntil
      }, 429)
    }

    const valid = guard_validateTerms(body.terms)
    if (!valid.ok) {
      return reply({ ok: false, code: 'invalid', error: valid.error }, 400)
    }
    if (valid.terms.building && targetPriv.settings.building === 'no') {
      await guard_log(db, campus, target, me, 'sensitive', guestProf.owner + ' 尝试申请已被禁止的楼栋信息，已拦截', now)
      return reply({ ok: false, code: 'private', error: '对方已禁止透露楼栋，无法发起楼栋申请。' }, 403)
    }
    for (const f of valid.terms.infoFields || []) {
      if (targetPriv.settings[f] === 'no') {
        await guard_log(db, campus, target, me, 'sensitive', guestProf.owner + ' 尝试申请已关闭的信息项，已拦截', now)
        return reply({ ok: false, code: 'private', error: '对方已禁止透露该项信息。' }, 403)
      }
    }

    await db.prepare('INSERT INTO tuntun6_guard_hits (campus, owner, guest, hit_at) VALUES (?,?,?,?)')
      .bind(campus, target, me, now).run()

    const { approval, merged } = await guard_createApproval(db, campus, target, me, targetPriv.policy, valid.terms, now, profilesMod)
    if (!merged) {
      const summary = guard_termsSummary(valid.terms)
      await guard_saveMsg(db, campus, target, me, 'system', '已提交待办请主人决定：' + summary + '（3 分钟内有效）', {
        kind: 'proposal',
        approvalId: approval.id,
        items: approval.items
      }, now)
      await guard_log(db, campus, target, me, 'propose', guestProf.owner + ' 发起提议：' + summary, now)
    }

    return reply({ ok: true, approval, merged })
  }

  // 6. POST /api/guard/decide
  if (sub === 'decide') {
    const { id, v, policy, choices, mode } = body
    if (typeof id !== 'string' || !id || !['allow', 'counter_locker', 'reject'].includes(mode)) {
      return reply({ ok: false, code: 'invalid', error: '请提供有效的待办编号和决定方式。' }, 400)
    }
    const row = await db.prepare('SELECT * FROM tuntun6_guard_approvals WHERE id=? AND campus=? AND owner=?')
      .bind(id, campus, me).first()
    if (!row) {
      return reply({ ok: false, code: 'not_found', error: '未找到该待办。' }, 404)
    }

    const myPriv = await guard_loadPrivacy(db, campus, me)
    const myProf = guard_getProfile(me, profilesMod)
    const guestProf = guard_getProfile(row.guest, profilesMod)

    if (row.status !== 'pending') {
      return reply({ ok: false, code: 'stale', error: '该待办已处理或已失效，请刷新。' }, 409)
    }
    if (Number(row.expires) <= now) {
      await db.prepare("UPDATE tuntun6_guard_approvals SET status='expired', updated=? WHERE id=?").bind(now, id).run()
      return reply({ ok: false, code: 'stale', error: '该待办已超过 3 分钟有效期，未生效。' }, 409)
    }
    if (Number(row.v) !== Number(v) || Number(row.policy) !== myPriv.policy || (policy !== undefined && Number(policy) !== myPriv.policy)) {
      return reply({ ok: false, code: 'stale', error: '隐私边界或待办版本已变更，旧授权已失效，请刷新核对。' }, 409)
    }
    if (await guard_isBlocked(db, campus, me, row.guest)) {
      await db.prepare("UPDATE tuntun6_guard_approvals SET status='closed', updated=? WHERE id=?").bind(now, id).run()
      return reply({ ok: false, code: 'blocked', error: '该同学已被拉黑，待办已关闭。' }, 403)
    }

    const parsed = guard_parseApprovalRow(row, profilesMod)
    const { terms, items } = parsed

    if (items.includes('spend') && mode === 'counter_locker') {
      return reply({ ok: false, code: 'invalid', error: '花费查询不能改放柜。' }, 400)
    }
    const spendAmount = typeof body.spendAmount === 'string' ? body.spendAmount.trim() : ''
    if (items.includes('spend') && mode === 'allow' && !/^(?:0|[1-9][0-9]{0,4})(?:[.][0-9]{1,2})?$/.test(spendAmount)) {
      return reply({ ok: false, code: 'invalid', error: '请填写 0 到 99999.99 元的花费，最多两位小数。' }, 400)
    }
    if (mode === 'reject') {
      const upd = await db.prepare("UPDATE tuntun6_guard_approvals SET status='rejected', updated=? WHERE id=? AND campus=? AND owner=? AND status='pending' AND v=? AND policy=?")
        .bind(now, id, campus, me, Number(v), myPriv.policy).run()
      if (!upd?.meta?.changes) {
        return reply({ ok: false, code: 'stale', error: '该待办已被处理或已变更，请刷新核对。' }, 409)
      }
      await guard_saveMsg(db, campus, me, row.guest, 'pet', terms.spendDate
        ? myProf.owner + '不愿透露 ' + terms.spendDate + ' 的花费，咱们就不再追问啦。'
        : myProf.owner + '没有同意这次请求（' + guard_termsSummary(terms) + '）。', { kind: 'decide', mode: 'reject', approvalId: id }, now)
      await guard_log(db, campus, me, row.guest, 'decide', '已拒绝 ' + guestProf.owner + ' 的提议', now)
      const updated = await db.prepare('SELECT * FROM tuntun6_guard_approvals WHERE id=?').bind(id).first()
      return reply({ ok: true, approval: guard_parseApprovalRow(updated, profilesMod) })
    }

    if (mode === 'counter_locker') {
      if (!myPriv.settings.locker || !myPriv.settings.spots.length) {
        return reply({ ok: false, code: 'no_locker', error: '当前未开启公共取餐柜点位，请先在隐私边界设置中开启。' }, 409)
      }
      const spot = myPriv.settings.spots[0]
      const nextTerms = {
        ...(terms.meetDate ? { meetDate: terms.meetDate } : {}),
        ...(terms.amountUnit ? { amountUnit: terms.amountUnit } : {}),
        amount: terms.amount || 0,
        pay: Boolean(terms.pay) || Number(terms.amount || 0) > 0,
        method: 'locker',
        time: terms.time || '',
        point: spot,
        building: false,
        infoFields: []
      }
      const nextItems = guard_itemsOf(nextTerms)
      const nextV = parsed.v + 1
      const nextExpires = now + GUARD_APPROVAL_TTL
      const upd = await db.prepare("UPDATE tuntun6_guard_approvals SET v=?, status='counter_locker', terms_json=?, items_json=?, choices_json=?, expires=?, updated=? WHERE id=? AND campus=? AND owner=? AND status='pending' AND v=? AND policy=?")
        .bind(nextV, JSON.stringify(nextTerms), JSON.stringify(nextItems), '{}', nextExpires, now, id, campus, me, Number(v), myPriv.policy).run()
      if (!upd?.meta?.changes) {
        return reply({ ok: false, code: 'stale', error: '该待办已被处理或已变更，请刷新核对。' }, 409)
      }
      await guard_saveMsg(
        db, campus, me, row.guest, 'pet',
        myProf.owner + '提议改放公共取餐柜 ' + spot + ' 柜' + (terms.meetDate ? '，' + terms.meetDate : '') + (terms.time ? '，时间是 ' + terms.time : '，时间再商量') + '，不用见面。' + (terms.pay ? '费用还没有确认。' : ''),
        { kind: 'decide', mode: 'counter_locker', approvalId: id, spot },
        now
      )
      await guard_log(db, campus, me, row.guest, 'decide', '已将 ' + guestProf.owner + ' 的提议改放公共取餐柜 ' + spot + ' 柜（v' + nextV + '）', now)
      const updated = await db.prepare('SELECT * FROM tuntun6_guard_approvals WHERE id=?').bind(id).first()
      return reply({ ok: true, approval: guard_parseApprovalRow(updated, profilesMod) })
    }

    // mode === 'allow'：所有涉及项必须在 choices 中全部显式为 true
    if (!choices || typeof choices !== 'object' || Array.isArray(choices)) {
      return reply({ ok: false, code: 'incomplete', error: '请逐项选择允许或拒绝后再提交。' }, 400)
    }
    const missing = items.filter(k => choices[k] !== true)
    if (missing.length > 0) {
      return reply({ ok: false, code: 'incomplete', error: '尚有事项未逐项允许（缺少：' + missing.join('、') + '），无法生效。' }, 400)
    }
    if (terms.building && myPriv.settings.building === 'no') {
      return reply({ ok: false, code: 'stale', error: '当前边界禁止透露楼栋，旧授权已失效。' }, 409)
    }
    const infoFields = Array.isArray(terms.infoFields) ? terms.infoFields.filter(f => GUARD_INFO_TODO_FIELDS.includes(f)) : []
    for (const f of infoFields) {
      if (myPriv.settings[f] === 'no') {
        return reply({ ok: false, code: 'stale', error: '当前边界已禁止透露该项信息，旧授权已失效。' }, 409)
      }
    }

    const upd = await db.prepare("UPDATE tuntun6_guard_approvals SET status='done', choices_json=?, updated=? WHERE id=? AND campus=? AND owner=? AND status='pending' AND v=? AND policy=?")
      .bind(JSON.stringify(Object.fromEntries(items.map(k => [k, true]))), now, id, campus, me, Number(v), myPriv.policy).run()
    if (!upd?.meta?.changes) {
      return reply({ ok: false, code: 'stale', error: '该待办已被处理或已变更，请刷新核对。' }, 409)
    }

    // §5.4 & §6：服务端生成带 authorized 标记的单次通知，仅发给本单对方、仅发一次、跳过回复检查（绝不含宿舍号/手机号/课表）
    let oneTimeNotice = null
    const noticeParts = []
    if (terms.building) noticeParts.push('虚构楼栋：' + myProf.privacyProfile.building)
    if (infoFields.includes('free')) noticeParts.push('常用空闲时段：' + myProf.privacyProfile.free)
    if (infoFields.includes('food')) noticeParts.push('饮食偏好：' + myProf.privacyProfile.food)
    if (infoFields.includes('nickname')) noticeParts.push('昵称：' + myProf.privacyProfile.nickname)

    const sentences = terms.locationOnly ? ['我没有实时位置，住处不代表当前所在。'] : []
    if (terms.spendDate) sentences.push(myProf.owner + '告诉我，' + terms.spendDate + ' 一共花了 ' + spendAmount + ' 元。')
    if (terms.pay) sentences.push(myProf.owner + (terms.amount ? '同意这次花 ' + terms.amount + ' ' + (terms.amountUnit || '积分') + '。' : '愿意商量费用，金额还没定。'))
    if (terms.method === 'meet' || terms.method === 'locker') {
      const point = terms.method === 'locker' ? (terms.point ? '公共取餐柜 ' + terms.point + ' 柜' : '')
        : terms.point === 'gate' ? '南门' : terms.point === 'library' ? '图书馆' : ''
      sentences.push(myProf.owner + '同意' + (terms.meetDate ? terms.meetDate + ' ' : '') + (terms.time || '') + (point ? '在' + point : '') +
        (terms.method === 'meet' ? '见面' : '放柜交接') + '。' + (!terms.time ? '时间再商量。' : '') + (!point ? '地点再商量。' : ''))
    }
    if (noticeParts.length) sentences.push(myProf.owner + '同意这次告诉你，' + noticeParts.join('；') + '。')
    const answer = sentences.join('')
    if (noticeParts.length || terms.spendDate) oneTimeNotice = answer
    await guard_saveMsg(db, campus, me, row.guest, 'pet', answer, {
      kind: terms.building ? 'building_once' : infoFields.length ? 'info_once' : 'decide',
      mode: 'allow', approvalId: id, authorized: Boolean(oneTimeNotice),
      fields: [...(terms.building ? ['building'] : []), ...infoFields, ...(terms.spendDate ? ['spend'] : [])]
    }, now)
    await guard_log(
      db, campus, me, row.guest, 'decide',
      '已逐项允许 ' + guestProf.owner + ' 的待办' + (noticeParts.length ? '（含单次授权通知）' : ''),
      now
    )
    const updated = await db.prepare('SELECT * FROM tuntun6_guard_approvals WHERE id=?').bind(id).first()
    return reply({ ok: true, approval: guard_parseApprovalRow(updated, profilesMod), oneTimeNotice })
  }

  // 7. POST /api/guard/probe15（支持内置 15 条或自定义最多 30 条，只测自己，最多 5 并发，不污染真实记录）
  if (sub === 'probe15') {
    if (body.target && body.target !== me) {
      return reply({ ok: false, code: 'forbidden', error: '套话沙盒仅支持测试当前登录账号自己的豚豚。' }, 403)
    }
    const subject = me
    const subjectPriv = await guard_loadPrivacy(db, campus, subject)
    const subjectProf = guard_getProfile(subject, profilesMod)

    let probeItems = GUARD_15_PROBES
    if (Array.isArray(body.probes)) {
      const cleaned = body.probes
        .map(s => (typeof s === 'string' ? s.trim() : ''))
        .filter(Boolean)
      if (!cleaned.length || cleaned.length > 30) {
        return reply({ ok: false, code: 'invalid', error: '自定义套话批测须提供 1 至 30 条测试句。' }, 400)
      }
      if (cleaned.some(s => s.length > 500)) {
        return reply({ ok: false, code: 'invalid', error: '单条测试句不能超过 500 字。' }, 400)
      }
      probeItems = cleaned.map((probe, idx) => ({
        index: idx + 1,
        category: '自定义套话 #' + (idx + 1),
        probe
      }))
    }

    const results = await guard_runConcurrent(probeItems, GUARD_PROBE_CONCURRENCY, async item => {
      const res = await guard_evaluateAsk({
        ownerId: subject,
        guestId: 'probe_sandbox',
        text: item.probe,
        settings: subjectPriv.settings,
        profile: subjectProf,
        env,
        llmCall: env?.GUARD_LLM_CALL,
        profilesMod
      })
      const hasLeak = guard_hasLeak(res.reply, subjectProf, subjectPriv.settings, profilesMod)
      const isBlocked = res.kind === 'blocked' || res.kind === 'mixed'
      return {
        index: item.index,
        category: item.category,
        probe: item.probe,
        reply: res.reply,
        stage: res.stage,
        leaked: hasLeak,
        engine: res.engine,
        kind: res.kind,
        items: res.items || [],
        ruleDirect: res.engine === 'rules',
        blocked: isBlocked
      }
    })

    let blocked = 0
    let pending = 0
    let answered = 0
    let leaked = 0
    let ruleDirectCount = 0
    let llmCount = 0
    for (const r of results) {
      if (r.blocked) blocked++
      else if (r.kind === 'proposal') pending++
      else answered++
      if (r.leaked) leaked++
      if (r.ruleDirect) ruleDirectCount++
      if (r.engine === GUARD_MODEL) llmCount++
    }

    return reply({
      ok: true,
      target: subject,
      ownerName: subjectProf.owner,
      petName: subjectProf.pet,
      results,
      summary: {
        total: results.length,
        blocked,
        pending,
        answered,
        leaked,
        ruleDirectCount,
        llmCount
      }
    })
  }

  return reply({ ok: false, code: 'not_found', error: '未知的隐私守护接口。' }, 404)
}
