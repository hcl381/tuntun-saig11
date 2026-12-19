// 第 15 题：需求匹配的打分纯函数（四因子固定权重 + 硬条件判断辅助 + 规则拆卡 + 建议）
// 只做计算，不读写任何状态。由 standin.mjs 组装成引擎钩子；Worker 打包时与其他模块拼接。

export const match_MAX_PER_ROUND = 3
export const match_AUTO_ROUNDS = 3
export const match_REPLY_MS = 5 * 60000
export const match_WEIGHTS = Object.freeze({ dist: 0.35, free: 0.30, will: 0.20, credit: 0.15 })
// 凌晨 00:00–06:30 默认不打扰（分钟数，不含 06:30）
export const match_QUIET_END = 390

const match_HOUR_MS = 3600000

export function match_deps(deps) {
  const parseMod = deps?.parseMod || (typeof mapModule !== 'undefined' ? mapModule : null)
  const profilesExt = deps?.profilesExt || (typeof profilesExtModule !== 'undefined' ? profilesExtModule : null)
  if (!parseMod) throw new Error('match_deps 缺少 parse.cjs 依赖')
  if (!profilesExt) throw new Error('match_deps 缺少 profiles-ext.cjs 依赖')
  return { parseMod, profilesExt }
}

export function match_clamp(value, min = 0, max = 100) {
  return Math.max(min, Math.min(max, value))
}

export function match_minuteOfBeijingDay(ms) {
  const d = new Date(ms + 8 * match_HOUR_MS)
  return d.getUTCHours() * 60 + d.getUTCMinutes()
}

// 委托的交接时段整体落在凌晨 00:00–06:30
export function match_isQuietWindow(start, end) {
  if (!Number.isFinite(start) || !Number.isFinite(end)) return false
  if (end - start >= 24 * match_HOUR_MS) return false
  const a = match_minuteOfBeijingDay(start)
  const b = match_minuteOfBeijingDay(end)
  return a < match_QUIET_END && b < match_QUIET_END && a <= b
}

export function match_calcDistScore(distance) {
  if (distance == null || !Number.isFinite(distance)) return 50
  if (distance <= 200) return 100
  if (distance > 1600) return 0
  return Math.round(((1600 - distance) / 1400) * 100)
}

// 空闲：在常用时段且手头无单 100；在常用时段、有单未满 65；不在常用时段 20；没写明确时间 60
export function match_calcFreeScore({ available, activeCount }) {
  if (available === null || available === undefined) return 60
  if (!available) return 20
  return activeCount > 0 ? 65 : 100
}

export function match_feeTier(fee, minFee) {
  if (!Number.isFinite(fee)) return 0
  if (fee >= minFee) return 35
  return minFee - fee <= 2 ? 15 : 0
}

// 意愿 = 擅长（40）+ 积分档位（35 / 15 / 0）+ 历史接单率 × 25
export function match_calcWill({ skilled, fee, minFee, acceptRate }) {
  const skill = skilled ? 40 : 0
  const feePart = match_feeTier(fee, minFee)
  const rate = Math.round(match_clamp(Number.isFinite(acceptRate) ? acceptRate : 0.75, 0, 1) * 25)
  return { will: match_clamp(skill + feePart + rate), parts: { skill, fee: feePart, rate } }
}

export function match_calcTotal(factors) {
  return Math.round(
    match_WEIGHTS.dist * factors.dist +
    match_WEIGHTS.free * factors.free +
    match_WEIGHTS.will * factors.will +
    match_WEIGHTS.credit * factors.credit
  )
}

export function match_walkMinutes(distance, duration) {
  if (!Number.isFinite(distance)) return null
  return Math.max(1, Math.ceil((Number.isFinite(duration) ? duration : distance / 1.25) / 60))
}

// 一句话理由：不提楼栋、房间和课表；时间只写“该时段空闲”或“不在常用时段”
export function match_reasonText({ distance, duration, available, skilled, kind, fee, minFee, credit, newbie }) {
  const parts = []
  const mins = match_walkMinutes(distance, duration)
  parts.push(mins ? `步行约 ${mins} 分钟` : '路线待定')
  parts.push(available === false ? '不在常用时段' : available ? '该时段空闲' : '时间待定')
  parts.push(skilled ? `擅长${kind}` : `不常做${kind}`)
  if (Number.isFinite(fee)) parts.push(fee >= minFee ? '积分够底价' : `积分比底价少 ${minFee - fee}`)
  parts.push(newbie ? `新手信用按 ${credit} 计` : `信用 ${credit}`)
  return parts.join('，')
}

// 对话里每人最多两个亮点
export function match_highlights({ distance, duration, available, skilled, kind, fee, minFee, credit }) {
  const list = []
  const mins = match_walkMinutes(distance, duration)
  if (mins && mins <= 12) list.push(`步行约 ${mins} 分钟`)
  if (skilled) list.push(`擅长${kind}`)
  if (available) list.push('该时段空闲')
  if (Number.isFinite(fee) && fee >= minFee) list.push('积分够底价')
  if (credit >= 90) list.push(`信用 ${credit}`)
  if (!list.length) list.push(mins ? `步行约 ${mins} 分钟` : '综合分靠前')
  return list.slice(0, 2)
}

// 无人可问或三轮无人接时，给出 1–2 条建议
export function match_buildSuggestions({ quiet = 0, far = 0, full = 0, paused = 0, budget = [], time = 0, neutral = 0, offline = 0 } = {}) {
  const tips = []
  if (quiet) tips.push('改到 7:00 之后再发，凌晨默认不打扰同学')
  if (budget.length) tips.push(`提高到 ${Math.min(...budget)} 积分，能覆盖婉拒同学的底价`)
  if (time && !quiet) tips.push('换一个更常见的时段，比如午间或傍晚')
  if (far) tips.push('把交接点改到取货点附近，缩短步行路程')
  if (full || paused) tips.push('同学们手头较忙，可以稍后再问')
  if (offline) tips.push('等同学上线，或开启模拟同学')
  if (neutral && tips.length < 2) tips.push('点“再问 3 人”继续找，或稍后再试')
  if (!tips.length) tips.push('调整时间、地点或积分后再试')
  return tips.slice(0, 2)
}

export function match_ruleParse(raw, parseMod) {
  const normalized = String(raw || '').normalize('NFKC').trim()
  // 去掉数字与时间/积分单位间的空格，确保“凌晨 3 点”“1 积分”能稳定抽取
  const compact = normalized
    .replace(/(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上|今早|明早|今晚|明晚|今天|明天)\s+([0-9零〇一二两三四五六七八九十]+)/g, '$1$2')
    .replace(/([0-9零〇一二两三四五六七八九十]+)\s*(点|时|分|分钟|小时|积分)/g, '$1$2')
  const parsed = parseMod.parse(compact)
  let { item, place, deadline, fee } = parsed
  // 时间词有时被留在任务内容里（如“明天凌晨 帮我买泡面” + “3点”），挪回时间字段
  const dayWord = /(今天|明天|后天|今晚|明晚|明早|今早)/
  const partWord = /(凌晨|早上|早晨|上午|中午|下午|傍晚|晚上)/
  if (deadline) {
    let prefix = ''
    const day = item.match(dayWord)
    if (day && !dayWord.test(deadline)) { prefix += day[1]; item = item.replace(day[1], '') }
    const part = item.match(partWord)
    if (part && !partWord.test(deadline)) { prefix += part[1]; item = item.replace(part[1], '') }
    deadline = prefix + deadline
    item = item.replace(/^[\s，,。]+/, '').trim()
  } else {
    const m = compact.match(/(?:今天|明天|后天)?凌晨\d+点(?:半|\d+分?)?/)
    if (m) {
      deadline = m[0]
      item = item.replace(m[0], '').trim()
    }
  }
  if (!item) item = compact.slice(0, 80)
  return { item, place: place || '', deadline: deadline || '', fee: Number.isInteger(fee) ? fee : null }
}
