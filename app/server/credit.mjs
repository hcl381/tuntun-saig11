// 信用模块与 Worker 的其他模块共用作用域。计算只使用订单摘要、注册时间和传入的时钟。
export const CREDIT_RULE = Object.freeze({
  wFulfil: 60, wStars: 40, starMax: 5, newbieBelow: 3, newbieScore: 70,
  windowDays: 7, quickSeconds: 180, cheapFee: 1, sybilAccounts: 3
})

export function credit_ruleText(rule = CREDIT_RULE) {
  const {wFulfil, wStars, starMax, newbieBelow, newbieScore, windowDays, quickSeconds, cheapFee, sybilAccounts} = rule
  const duration = quickSeconds % 60 ? quickSeconds + ' 秒' : quickSeconds / 60 + ' 分钟'
  return [
    `信用分（0–${wFulfil + wStars}，只用于豚豚互助）`,
    '1. 计入的单：帮手已送达，或已过约定截止时间仍未送达，并且没有命中下面三种情况。发单、接单都算。签收和评价不影响一单计不计入。',
    '2. 违约：帮手没在约定截止时间前（含正点）送达，记帮手违约一次。送晚了、到截止还没送达，都算违约。没有截止时间的单不会违约。只有帮手会违约。',
    '3. 履约率 = 1 − 违约次数 ÷ 接单数。只看你当帮手的单；没接过单记 100%。',
    `4. 均分 = 收到的星数之和 ÷ 收到评价的单数。只算对方已经给的星（1–${starMax}），没评的不算。`,
    `5. 信用分 = ${wFulfil} × 履约率 + ${wStars} × 均分 ÷ ${starMax}，最后一步四舍五入到整数。`,
    `6. 计入的单不足 ${newbieBelow} 单，或还没收到过评价，显示"新人"，派单时信用按 ${newbieScore} 计。`,
    '三种不计入的情况（防刷分；不扣分，命中的单对双方都不计）',
    `① 同两人反复：同一对同学 ${windowDays} 天内只计 1 单。距两人上一笔计入的单不足 ${windowDays} 天的，不计。`,
    `② 空单：从发单人选定帮手到送达不到 ${duration}，或跑腿费只有 ${cheapFee} 积分。`,
    `③ 新号扎堆：注册不足 ${windowDays} 天的号算新号。同一个人 ${windowDays} 天内和至少 ${sybilAccounts} 个不同的新号成交，这些单都不计。`,
    '时间一律按北京时间。数据：200 条虚拟历史单（11 月 19 日至 12 月 18 日，所有校园相同），加上本校园上线后的实时单。'
  ]
}

const credit_day = 86400000
const credit_date = ms => new Date(ms + 8 * 3600000).toISOString()
const credit_short = ms => credit_date(ms).slice(5, 10)
const credit_ms = x => x == null ? null : typeof x === 'number' ? x : Date.parse(x)
const credit_names = '小满 阿宁 小乔 陈晨 林夕 阿泽 小夏 嘉嘉 墨墨 大白 阿远 小七 安安 南星 小鱼 小林 小叶 晓晓 一一 木木 言言 阿川 糖糖 阿辰'.split(' ')
const credit_name = id => credit_names[id === 'blue' ? 0 : Number(id.replace(/^agent/, ''))] ?? id

export function credit_fromOrder(id, state) {
  const t = state.task
  if (!t?.helper || !['agreed','picked','delivered','rating','done'].includes(t.status)) return null
  const accept = state.messages?.findLast(m => m.type === 'ACCEPT' && m.to === t.helper)
  return {id, src:'l', o:t.owner, h:t.helper, a:credit_ms(accept?.time),
    v:credit_ms(t.deliveredAt), d:credit_ms(t.deadlineAt), f:t.fee,
    sh:t.ratings?.blue ?? null, so:t.ratings?.helper ?? null}
}

function credit_gap(ms) {
  const units = [[credit_day,'天'], [3600000,'小时'], [60000,'分'], [1000,'秒']]
  const parts = []
  for (const [unit, label] of units) {
    if (ms >= unit) parts.push(Math.floor(ms / unit) + ' ' + label)
    ms %= unit
    if (parts.length === 2) break
  }
  return parts.join(' ') || '不足 1 秒'
}

// 对每个目标分别扫描。被多个窗口覆盖的订单只需展示一次该目标的有效证据。
function credit_sybil(candidates, joined, rule, groups) {
  for (const [target, list] of candidates) {
    let covered = 0
    for (let i = 0; i < list.length; i++) {
      let end = i
      const ids = new Set()
      while (end < list.length && list[end].x.t - list[i].x.t < rule.windowDays * credit_day) {
        ids.add(list[end++].other)
      }
      if (ids.size < rule.sybilAccounts || end <= covered) continue
      const accounts = [...ids].map(id => ({id, joined:credit_date(joined[id]).slice(0,10)}))
      const summary = `${ids.size} 个新号与${credit_name(target)}成交`
      const names = accounts.map(c => credit_name(c.id) + ' ' + c.joined.slice(5) + ' 注册').join('、')
      const text = `③ ${rule.windowDays} 天内 ${summary}（${names}）`
      const window = list.slice(i, end).map(r => r.x)
      groups.sybil.push({target, accounts, ids:window.map(x => x.id),
        text:`③ ${credit_short(window[0].t)} 至 ${credit_short(window.at(-1).t)}，${summary}`})
      for (let j = Math.max(covered, i); j < end; j++) {
        list[j].x.flags.push({rule:3, target, accounts, text})
      }
      covered = end
    }
  }
}

export function credit_score({n,h,late,m,stars}, rule = CREDIT_RULE) {
  const newbie = n < rule.newbieBelow || m === 0
  const den = (h || 1) * m
  const num = rule.wFulfil * ((h || 1) - late) * m + rule.wStars / rule.starMax * stars * (h || 1)
  const score = newbie ? null : Math.floor((2 * num + den) / (2 * den))
  return {num, den, score, newbie, dispatch:newbie ? rule.newbieScore : score}
}

export function credit_compute(liveRecords, history, joined, now, rule = CREDIT_RULE) {
  const groups = {pair:[], empty:[], sybil:[]}
  const people = Object.fromEntries(Object.entries(joined).map(([id, ms]) =>
    [id, {joined:credit_date(ms).slice(0,10), n:0, h:0, late:0, m:0, stars:0, rows:[]}]))
  const records = []
  const span = rule.windowDays * credit_day
  const candidates = new Map()
  for (const r of [...history, ...liveRecords]) {
    if (r.v == null && (r.d == null || r.d > now)) continue
    const late = r.d != null && (r.v == null || r.v > r.d)
    records.push({...r, t:late ? r.d : r.v, late, flags:[]})
  }
  records.sort((a,b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const x of records) {
    if (x.a != null && x.v != null && x.v - x.a < rule.quickSeconds * 1000) {
      const sec = Math.floor((x.v - x.a) / 1000)
      x.flags.push({rule:2, kind:'quick', sec,
        text:`② 从选定帮手到送达 ${Math.floor(sec / 60)} 分 ${String(sec % 60).padStart(2,'0')} 秒`})
    }
    if (x.f <= rule.cheapFee) x.flags.push({rule:2, kind:'fee', text:`② 跑腿费 ${x.f} 积分`})
    if (x.flags.length) groups.empty.push({id:x.id, who:[x.o,x.h], text:x.flags.map(f => f.text).join('；')})
    for (const [target, other] of [[x.o,x.h],[x.h,x.o]]) {
      if (x.t - joined[other] >= span) continue
      if (!candidates.has(target)) candidates.set(target, [])
      candidates.get(target).push({x, other})
    }
  }
  credit_sybil(candidates, joined, rule, groups)
  const last = new Map()
  const verdicts = new Map()
  for (const x of records) {
    const key = [x.o,x.h].sort().join('/')
    const prev = last.get(key)
    // 同时给出 ① 和 ②③ 的证据，但只有计入的单才能成为下一笔的锚点。
    if (prev && x.t - prev.t < span) {
      const gapMs = x.t - prev.t
      x.flags.unshift({rule:1, prev:prev.id, gapMs, text:'① 距你们上一笔计入的单 ' + credit_gap(gapMs)})
      if (!prev.group) {
        prev.group = {a:prev.o, b:prev.h, ids:[prev.id], kept:1, dropped:0}
        groups.pair.push(prev.group)
      }
      const g = prev.group
      g.ids.push(x.id)
      g.dropped++
      g.text = `① ${credit_short(prev.t)} 至 ${credit_short(x.t)} 共 ${g.ids.length} 单，只计第 1 单`
    }
    const kept = !x.flags.length
    if (kept) last.set(key,x)
    const lateMin = x.late && x.v != null ? Math.ceil((x.v - x.d) / 60000) : null
    const texts = x.flags.map(f => f.text)
    if (kept && x.late) texts.push(x.v == null ? '到截止还没送达，记违约 1 次' : `晚 ${lateMin} 分钟送达，记违约 1 次`)
    verdicts.set(x.id, {kept, texts})
    const date = credit_date(x.t)
    for (const id of [x.o,x.h]) {
      const p = people[id]
      const helper = id === x.h
      const got = helper ? x.sh : x.so
      p.rows.push({id:x.id, src:x.src, day:date.slice(0,10), time:date.slice(11,16),
        with:helper ? x.o : x.h, role:helper ? 'helper' : 'owner', fee:x.f,
        done:!helper ? null : x.v == null ? 'undelivered' : x.late ? 'late' : 'onTime',
        lateMin:helper ? lateMin : null, got, kept, flags:x.flags})
      if (!kept) continue
      p.n++
      if (helper) { p.h++; if (x.late) p.late++ }
      if (got != null) { p.m++; p.stars += got }
    }
  }
  for (const p of Object.values(people)) {
    Object.assign(p, credit_score(p, rule))
    p.rows.reverse()
  }
  return {rule, counts:{history:history.length, live:records.filter(x => x.src === 'l').length}, people, groups, verdicts}
}

export function credit_view({rule, counts, people, groups}, me) {
  const view = {}
  for (const [id,p] of Object.entries(people)) {
    view[id] = {...p, rows:p.rows.map(row => ({...row, time:id === me ? row.time : null}))}
  }
  return {ruleText:credit_ruleText(rule), rule, counts, people:view, groups}
}

export function credit_dispatchMap({people}) {
  return Object.fromEntries(Object.entries(people).map(([id,p]) => [id, {score:p.dispatch, newbie:p.newbie}]))
}

export function credit_verdict(result, orderId) {
  return result.verdicts.get(orderId) ?? null
}

export function credit_install(historyJson) {
  const joined = Object.fromEntries(Object.entries(historyJson.joined).map(([id,day]) =>
    [id, Date.parse(day + 'T00:00:00+08:00')]))
  const history = historyJson.orders.map(r =>
    ({...r, src:'h', a:credit_ms(r.a), v:credit_ms(r.v), d:credit_ms(r.d)}))
  return {
    fromOrder:credit_fromOrder, view:credit_view, dispatchMap:credit_dispatchMap, verdict:credit_verdict,
    compute:(liveRecords, now = Date.now()) => credit_compute(liveRecords, history, joined, now)
  }
}
