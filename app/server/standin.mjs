// 第 15 题：注入第 11 题引擎的钩子（统一默认偏好、硬条件与四因子排序、模拟同学的决定规则）。
// 豚豚只给建议，接不接由同学本人决定。没登录的同学只在开启「模拟同学」的校园里由程序扮演本人。
import {
  match_deps,
  match_clamp,
  match_isQuietWindow,
  match_calcDistScore,
  match_calcFreeScore,
  match_calcWill,
  match_calcTotal,
  match_reasonText,
  match_highlights,
  match_buildSuggestions,
  match_ruleParse,
  match_MAX_PER_ROUND,
  match_AUTO_ROUNDS,
  match_REPLY_MS,
  match_WEIGHTS
} from './match.mjs'

// 同步 32 位 FNV-1a，同一单同一版本结果可复现
export function standin_hash32(text) {
  let h = 0x811c9dc5
  const s = String(text)
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h >>> 0
}

export const STANDIN_NEUTRAL = ['临时有事', '这会儿走不开', '今天想歇一下']
export const STANDIN_EXCLUDE_LABELS = {
  self: '发单人本人',
  paused: '暂停接单',
  full: '手头已满',
  exception: '该时段不方便',
  far: '超出最远距离',
  quiet: '凌晨不打扰',
  asked: '本版已问过'
}

export function standin_freeText(slots) {
  if (!Array.isArray(slots) || !slots.length) return '时间灵活'
  const days = { daily: '', weekday: '工作日 ', weekend: '周末 ' }
  return slots.map(s => (days[s.days] ?? '') + s.start + '–' + s.end).join('、')
}

export function standin_createHooks(deps) {
  const { profilesExt } = match_deps(deps)
  const ext = id => profilesExt.getProfileExt(id)
  function info(id) {
    const x = ext(id)
    const newbie = !!x?.credit?.isNewbie
    return {
      acceptRate: Number.isFinite(x?.acceptRate) ? x.acceptRate : 0.75,
      credit: match_clamp(Number.isFinite(x?.credit?.score) ? x.credit.score : 85),
      newbie
    }
  }
  return {
    perRound: match_MAX_PER_ROUND,
    autoRounds: match_AUTO_ROUNDS,
    replyMs: match_REPLY_MS,
    weights: match_WEIGHTS,
    excludeLabels: STANDIN_EXCLUDE_LABELS,
    info,
    // 全站唯一的一套默认偏好，「我的豚豚」保存的值照旧覆盖
    prefsDefaults(id) {
      const d = ext(id)?.matchDefaults
      if (!d) return null
      return {
        status: 'available', busyUntil: null,
        slots: d.slots.map(({ days, start, end }) => ({ days, start, end })),
        exceptions: [], skills: [...d.skills],
        maxDistance: d.maxDistance, minFee: d.minFee, maxOrders: d.maxOrders, note: ''
      }
    },
    freeText: standin_freeText,
    // 硬条件 + 四因子。a 为引擎 assess 的结果（同一套偏好与路程）
    evaluate({ id, a, kind, fee, minFee, start, end, credit: given }) {
      const base = info(id)
      const { acceptRate } = base
      const newbie = given ? !!given.newbie : base.newbie
      const credit = given ? given.score : base.credit
      let excluded = null
      if (a.paused) excluded = 'paused'
      else if (a.full) excluded = 'full'
      else if (a.exceptionConflict) excluded = 'exception'
      else if (a.tooFar) excluded = 'far'
      else if (a.available === false && match_isQuietWindow(start, end)) excluded = 'quiet'
      const free = match_calcFreeScore({ available: a.available, activeCount: a.activeCount })
      const { will, parts } = match_calcWill({ skilled: a.skilled, fee, minFee, acceptRate })
      const factors = { dist: match_calcDistScore(a.distance), free, will, credit }
      const facts = { distance: a.distance, duration: a.duration, available: a.available, skilled: a.skilled, kind, fee, minFee, credit, newbie }
      return {
        excluded,
        score: match_calcTotal(factors),
        factors,
        willParts: { ...parts, rateValue: acceptRate },
        reasonText: match_reasonText(facts),
        highlights: match_highlights(facts)
      }
    },
    random(key) {
      return standin_hash32(key) / 4294967296
    },
    // 模拟同学扮演本人：时段、预算、接单率依次判断；r 对同一单同一版本固定
    decide({ inSlot, fee, minFee, acceptRate, r, key }) {
      if (!inSlot) return { offer: false, code: 'time', reason: '这个时段不方便' }
      const gap = minFee - fee
      if (gap > 2) return { offer: false, code: 'budget', reason: '预算暂不合适', minFee }
      if (r >= acceptRate) return { offer: false, code: 'neutral', reason: STANDIN_NEUTRAL[standin_hash32(key + '|why') % 3] }
      return { offer: true, fee: gap > 0 ? minFee : fee }
    },
    suggestions: match_buildSuggestions,
    ruleParse: raw => match_ruleParse(raw, match_deps(deps).parseMod)
  }
}
