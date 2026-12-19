// 第 15 题：需求匹配视图（严格遵守 02-界面约束.md，注册到 window.TuntunExt）
// 只读 11 引擎里同一份派单状态（t.rounds / t.match / t.candidates），不另开面板，不另发请求。
// 对话区讲过程，操作区只放需要决定的东西，订单栏给汇总，地图只高亮本轮，静态规则收进 ⓘ。
(function () {
  'use strict'

  const PER_ROUND = 3
  const CAUSE = {
    first: '',
    allDeclined: '上一轮都婉拒了',
    timeout: '等满了 5 分钟',
    manual: '你选择了问下一轮',
    revised: '委托已修改，从第 1 轮重新问',
    rematch: '原帮手拒绝了改约，换一位',
    more: '你点了再问 3 人'
  }
  const EXCLUDE = {
    paused: '暂停接单', full: '手头已满', exception: '该时段不方便',
    far: '超出最远距离', quiet: '凌晨不打扰', self: '发单人本人'
  }
  const RULES_TEXT = '综合分 = 距离 35% + 空闲 30% + 意愿 20% + 信用 15%。每轮最多问 3 人，没人报价自动扩圈，最多自动 3 轮；真人 5 分钟未回也会扩圈。暂停、忙碌、单满、超出最远距离的同学不会被邀请，凌晨 00:00–06:30 默认不打扰。'
  const STANDIN_TEXT = '模拟同学：没登录的同学由程序扮演本人，按本人的时段、最低积分和历史接单率决定接不接，只演示接单决定。真人一登录，所有新的决定只由本人做。'
  const PREFS_TEXT = '暂停、忙碌、单满、例外时段、超出最远距离，以及常用时段不覆盖的凌晨，不会被邀请；常用时段、擅长的事和最低积分影响排序。豚豚只给建议，接不接由你决定。'

  let expandedId = ''
  let tipSeq = 0

  const st = () => window.TuntunExt?.getState?.() || {}
  const hooked = t => !!(t && Array.isArray(t.rounds))
  const nameOf = id => person(id).owner || id
  const short = t => String(t?.item || t?.raw || '待补充').replace(/^(?:帮我|麻烦|请)/, '').slice(0, 12)
  const lastRound = t => t?.rounds?.at(-1) || null
  const roundOpen = t => { const r = lastRound(t); return r && !r.closedAt ? r : null }
  const cand = (t, id) => t.candidates.find(c => c.id === id)
  const rowOf = (t, id) => t.match?.rows?.find(r => r.id === id)

  // ---------- ⓘ 说明组件 ----------
  function info(text, label = '说明') {
    const id = 'm15tip' + (++tipSeq)
    return '<span class="infoTip"><button type="button" class="infoBtn" data-a="m15Info" aria-expanded="false" aria-describedby="' + id + '" aria-label="' + e(label) + '">' +
      ic('info', 15) + '</button><span class="infoPop" role="tooltip" id="' + id + '">' + e(text) + '</span></span>'
  }
  function closeTips(except) {
    for (const el of document.querySelectorAll('.infoTip.pinned')) {
      if (el === except) continue
      el.classList.remove('pinned')
      el.querySelector('.infoBtn')?.setAttribute('aria-expanded', 'false')
    }
  }
  // 浮层用固定定位，避免被可滚动的操作区、地图面板裁掉
  function placeTip(box) {
    const btn = box?.querySelector('.infoBtn'), pop = box?.querySelector('.infoPop')
    if (!btn || !pop) return
    const r = btn.getBoundingClientRect()
    const w = pop.offsetWidth, h = pop.offsetHeight
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))
    const below = r.bottom + 6
    const top = below + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 6) : below
    pop.style.left = Math.round(left) + 'px'
    pop.style.top = Math.round(top) + 'px'
  }
  for (const type of ['mouseover', 'focusin']) {
    document.addEventListener(type, ev => {
      const box = ev.target.closest?.('.infoTip')
      if (box) placeTip(box)
    })
  }
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return
    const open = document.querySelector('.infoTip.pinned') || document.activeElement?.closest?.('.infoTip')
    if (!open) return
    closeTips()
    open.classList.add('quiet')
    setTimeout(() => open.classList.remove('quiet'), 600)
    ev.stopPropagation()
  }, true)
  document.addEventListener('click', ev => {
    if (!ev.target.closest?.('.infoTip')) closeTips()
  })

  // ---------- 标签与因子条 ----------
  function sourceTag(c) {
    return c?.simulated
      ? '<span class="srcTag srcTag-virtual">模拟同学</span>'
      : '<span class="srcTag srcTag-human">真人</span>'
  }
  function miniBars(f) {
    const v = f || {}
    return '<div class="m15Row2">' + [['距离', v.dist], ['空闲', v.free], ['意愿', v.will], ['信用', v.credit]].map(([k, n]) => {
      const pct = Math.max(0, Math.min(100, Number(n) || 0))
      return '<span class="m15Mini"><i>' + k + '</i><b class="factorTrack"><span class="factorFill" style="width:' + pct + '%"></span></b><em class="mono">' + pct + '</em></span>'
    }).join('') + '</div>'
  }
  function fullBars(f) {
    const v = f || {}
    return '<div class="factorBars">' + [['距离', v.dist], ['空闲', v.free], ['意愿', v.will], ['信用', v.credit]].map(([k, n]) => {
      const pct = Math.max(0, Math.min(100, Number(n) || 0))
      return '<span>' + k + '</span><span class="factorTrack"><span class="factorFill" style="width:' + pct + '%"></span></span><span class="mono">' + pct + '</span>'
    }).join('') + '</div>'
  }
  function willText(c, kind) {
    const w = c.willParts
    if (!w) return ''
    const rate = Math.round((w.rateValue ?? 0) * 100)
    return (w.skill ? '擅长' + kind + ' +40' : '不常做' + kind + ' +0') + ' · ' +
      (w.fee === 35 ? '积分够底价 +35' : w.fee === 15 ? '比底价少 1–2 分 +15' : '比底价少得多 +0') + ' · ' +
      '历史接单 ' + rate + '% +' + w.rate
  }
  function diffTag(t, c) {
    const p = c.proposal
    if (!p) return ''
    const keys = ['item', 'place', 'deadline', 'fee'].filter(k => p[k] != null && String(p[k]) !== String(t[k]))
    if (!keys.length) return ''
    const names = { item: '内容', place: '地点', deadline: '时间', fee: '积分' }
    const detail = keys.map(k => names[k] + ' ' + t[k] + ' → ' + p[k]).join('；')
    if (keys.length === 1 && keys[0] === 'fee') return '<span class="m15Diff" title="' + e(detail) + '">改价 ' + e(t.fee) + '→' + e(p.fee) + '</span>'
    return '<span class="m15Diff" title="' + e(detail) + '">条件有改动</span>'
  }
  function statusArea(t, c) {
    if (c.status === 'offered') {
      const fee = c.proposal?.fee ?? c.fee
      return diffTag(t, c) +
        button('decline', '婉拒', c.id, 'm15Btn') +
        button('counter', '协商', c.id, 'm15Btn line') +
        button('accept', '确认 ' + e(fee) + ' 积分', c.id, 'm15Btn primary')
    }
    if (c.status === 'pending') return '<span class="m15State">' + (c.proposal ? '已发新条件，等本人答复' : '等待本人确认') + '</span>'
    if (c.status === 'declined') return '<span class="m15State bad">已婉拒 · ' + e(String(c.reason || '').replace(/[。.]$/, '').slice(0, 14)) + '</span>'
    if (c.status === 'selected') return '<span class="badge badge-ok">已选中</span>'
    if (c.timeout) return '<span class="badge badge-warn">超时未回</span>'
    if (c.manual) return '<span class="m15State">未答复</span>'
    return '<span class="m15State">邀请已结束</span>'
  }

  // ---------- 紧凑对比卡 ----------
  function card(t, c, kind) {
    const p = person(c.id)
    const open = expandedId === c.id
    const row1 = '<div class="m15Row1">' +
      '<button type="button" class="m15Who" data-a="m15Expand" data-id="' + e(c.id) + '" aria-expanded="' + open + '">' + avatar(p) +
        '<b>' + e(p.owner) + '</b><small>' + e(p.name) + '</small></button>' +
      '<span class="m15Meta">' + sourceTag(c) + '<span class="badge mono">综合 ' + e(c.score ?? '—') + '</span></span>' +
      '<span class="m15Status">' + statusArea(t, c) + '</span></div>'
    let more = ''
    if (open) {
      const advice = !c.simulated && (c.recommendation || (c.status === 'pending' && c.reason))
        ? '<div class="matchAdvice">' + (c.recommendation ? '<span class="srcTag srcTag-llm">建议 · 赛方模型 qwen4-max</span> ' : '') + helperAdvice(c) + '</div>' : ''
      more = '<div class="m15More"><div class="matchReason">' + e(c.reasonText || rowOf(t, c.id)?.reasonText || '') + '</div>' +
        fullBars(c.factors) +
        (c.willParts ? '<div class="m15Will">意愿 ' + e(c.factors?.will) + ' = ' + e(willText(c, kind)) + ' ' + info('意愿 = 擅长这类事 40 + 积分档位（够底价 35，少 1–2 分 15，更少 0）+ 历史接单率 × 25。历史接单率为虚拟历史。', '意愿怎么算') + '</div>' : '') +
        (c.proposal?.reason ? '<p>理由 · ' + e(c.proposal.reason) + '</p>' : '') +
        advice + '</div>'
    }
    const cls = 'm15Card' + (open ? ' open' : '') + (c.status === 'offered' ? ' offered' : '') +
      (['declined', 'closed'].includes(c.status) ? ' done' : '')
    return '<div class="' + cls + '" data-m15card="' + e(c.id) + '">' + row1 + miniBars(c.factors) + more + '</div>'
  }

  // ---------- 操作区（发单人） ----------
  function headLine(t, r) {
    const invited = r ? r.invited.length : 0
    const cap = t.rematching ? 1 : PER_ROUND
    const offered = t.candidates.filter(c => c.status === 'offered').length
    const end = t.deadlineAt
    return '<div class="m15Head"><h3><span>第 ' + (r?.no ?? 1) + ' 轮</span><small class="mono">' + invited + '/' + cap + ' 人 · ' + offered + ' 人报价' +
      (Number.isFinite(end) ? ' · <b data-until="' + end + '">' + remaining(end) + '</b>' : '') + '</small>' +
      info(RULES_TEXT, '派单规则') + '</h3><span class="m15Acts">' + headButtons(t, r) + button('edit', '修改委托', '', 'subtle') + '</span></div>'
  }
  function headButtons(t, r) {
    const offered = t.candidates.some(c => c.status === 'offered')
    const realWaiting = t.candidates.some(c => c.status === 'pending' && !c.simulated)
    if (!offered && realWaiting && r && !r.closedAt) return button('askMore', '问下一轮', '', 'm15Btn line')
    if (t.roundsExhausted && !t.candidates.some(c => ['pending', 'offered'].includes(c.status))) return button('askMore', '再问 3 人', '', 'm15Btn line')
    return ''
  }
  function stuckBlock(t) {
    const s = t.stuck
    if (!s) return ''
    if (s.kind === 'offline' && !state.standIns) {
      return '<div class="m15Prompt"><p>' + (state.online.filter(id => id !== me).length ? '在线的同学都不方便，' : '现在只有你在线。') +
        '开启模拟同学后，没登录的同学由程序扮演本人答复。' + info(STANDIN_TEXT, '什么是模拟同学') + '</p>' +
        button('m15StandIns', '开启模拟同学', 'on', 'primary m15Btn') + '</div>'
    }
    const title = s.kind === 'hard' ? '这次没有可以邀请的同学' : s.kind === 'exhausted' ? '已问 ' + (lastRound(t)?.no ?? 3) + ' 轮，暂时没人接' :
      s.kind === 'late' ? '委托时间已过' : '能问的同学都问过了'
    return '<div class="m15Prompt"><p><b>' + title + '</b>' + (s.tips?.length ? '　建议' + e(s.tips.join('；')) + '。' : '') + '</p></div>'
  }
  function ownerDock(t) {
    const r = lastRound(t)
    const kind = t.match?.category || '委托'
    let cards = ''
    if (r) {
      const list = r.invited.map(id => cand(t, id)).filter(Boolean)
      cards = '<div class="m15Cards">' + list.map(c => card(t, c, kind)).join('') + '</div>'
    }
    const head = r ? headLine(t, r) : '<div class="m15Head"><h3><span>派单</span>' + info(RULES_TEXT, '派单规则') + '</h3><span class="m15Acts">' + button('edit', '修改委托', '', 'subtle') + '</span></div>'
    return '<div class="m15Dock">' + head + stuckBlock(t) + cards + '</div>'
  }
  function simulatedHelperHint(t) {
    if (!mine || !t?.helper) return ''
    const c = cand(t, t.helper)
    if (!c?.simulated || state.online.includes(t.helper)) return ''
    return '<p class="m15Hint">' + ic('info', 14) + 'TA 是模拟同学，只演示接单决定。要继续取货送达，请另开窗口用校园码登录 TA 的账号。</p>'
  }

  // ---------- 对话区（发单人） ----------
  function say(id, text, meta, tag) {
    const p = person(id)
    return '<div class="msg">' + avatar(p) + '<div><b>' + e(p.name) + '</b><small>' + meta + '</small>' + (tag || '') + '<p>' + e(text) + '</p></div></div>'
  }
  function roundIntro(t, r) {
    const names = r.invited.map(nameOf)
    const notes = (r.notes || []).map(n => nameOf(n.id) + '：' + n.highlights.join('，')).join('；')
    const lead = r.no === 1 && r.cause === 'first' ? '先问' : r.cause === 'rematch' ? '换问' : '再问'
    return '<div class="roundSep"><span>第 ' + r.no + ' 轮 · 问 ' + r.invited.length + ' 人</span>' + (CAUSE[r.cause] ? '<small>' + e(CAUSE[r.cause]) + '</small>' : '') + '</div>' +
      say(me, lead + names.join('、') + '。' + notes + '。', ' · 按综合分排序', '<span class="srcTag srcTag-rule">规则</span>')
  }
  function replyText(m) {
    if (m.type === 'DECLINE') return '婉拒：' + m.text
    return displayMessage(m)
  }
  function ownerStream(t) {
    let html = humanText(t) + say(me, '已收到授权：' + (t.item || '') + ' → ' + (t.place || '') + ' · ' + (t.deadline || '') + ' · ' + (t.fee ?? '') + ' 积分。', '')
    const marks = new Map()
    for (const r of t.rounds) {
      const at = r.msgAt ?? 0
      if (!marks.has(at)) marks.set(at, [])
      marks.get(at).push(r)
    }
    state.messages.forEach((m, i) => {
      for (const r of marks.get(i) || []) html += roundIntro(t, r)
      if (m.from === t.owner && ['REQUEST', 'CLOSE'].includes(m.type)) return
      const from = person(m.from), to = person(m.to)
      const meta = ' · ' + e(from.owner) + ' → ' + e(to.owner) + ' · 第 ' + m.rev + ' 版' + (m.trace ? ' · ' + traceLabel(m.trace) : '')
      const tag = m.from !== t.owner ? (m.payload?.simulated ? '<span class="srcTag srcTag-virtual">模拟同学</span>' : '<span class="srcTag srcTag-human">真人</span>') : ''
      html += say(m.from, replyText(m), meta, tag)
    })
    for (const r of marks.get(state.messages.length) || []) html += roundIntro(t, r)
    const s = t.stuck
    if (s && t.status === 'matching' && !t.candidates.some(c => ['pending', 'offered'].includes(c.status))) {
      const counts = Object.entries(s.counts || {}).filter(([k]) => EXCLUDE[k]).map(([k, n]) => EXCLUDE[k] + ' ' + n + ' 人').join('、')
      const why = s.kind === 'hard' ? '这次没有可以邀请的同学' + (counts ? '（' + counts + '）' : '') + '，所以没有打扰任何人。' :
        s.kind === 'exhausted' ? '已经问了 ' + (lastRound(t)?.no ?? 3) + ' 轮，暂时没人接。' :
        s.kind === 'offline' ? '现在没有其他同学在线，也没开模拟同学。' :
        s.kind === 'late' ? '委托时间已过。' : '能问的同学都问过了。'
      html += say(me, why + (s.tips?.length ? '建议：' + s.tips.join('；') + '。' : ''), ' · 规则', '<span class="srcTag srcTag-rule">规则</span>')
    }
    return html
  }

  // ---------- 订单栏汇总 ----------
  function stats(list) {
    const orders = list.map(o => o.task).filter(hooked)
    const accepted = orders.filter(t => t.firstOfferRound != null)
    const avg = accepted.length ? accepted.reduce((s, t) => s + t.firstOfferRound, 0) / accepted.length : 0
    const maxPer = orders.reduce((m, t) => Math.max(m, ...t.rounds.map(r => r.invited.length), 0), 0)
    const settled = orders.filter(t => t.firstOfferRound == null && (t.roundsExhausted || t.stuck && ['hard', 'late', 'none', 'exhausted'].includes(t.stuck.kind)))
    return { orders, accepted, avg, maxPer, settled }
  }
  const avgText = n => (Math.round(n * 10) / 10).toFixed(1)
  function optionText(t) {
    const head = t.status === 'draft' ? '待授权' : null
    if (head) return head + ' · ' + short(t)
    if (t.status === 'matching') {
      const r = lastRound(t)
      const offer = t.candidates.find(c => c.status === 'offered')
      if (offer) return '第 ' + (offer.round ?? r?.no ?? 1) + ' 轮 · ' + nameOf(offer.id) + '报价 · ' + short(t)
      if (t.stuck?.kind === 'offline') return '等人上线 · ' + short(t)
      if (t.stuck && !t.candidates.some(c => c.status === 'pending')) return '无人接 · ' + short(t)
      return '第 ' + (r?.no ?? 1) + ' 轮 · 等待中 · ' + short(t)
    }
    return phase[t.status] + (t.helper ? ' · ' + nameOf(t.helper) : '') + ' · ' + short(t)
  }
  function patchOrderBar() {
    const bar = $('orderBar')
    if (!bar || bar.hidden || role !== 'blue') return
    const list = listFor('blue')
    const { orders, accepted, avg } = stats(list)
    for (const opt of bar.querySelectorAll('option')) {
      const o = list.find(x => x.task.id === opt.value)
      if (o && hooked(o.task)) opt.textContent = (unread(o) ? '● ' : '') + optionText(o.task)
    }
    if (orders.length < 2) return
    const label = bar.querySelector('label')
    if (!label) return
    const text = '发起 ' + list.length + ' 单 · ' + accepted.length + ' 单有人接' + (accepted.length ? ' · 平均 ' + avgText(avg) + ' 轮' : '')
    label.outerHTML = '<button type="button" class="m15Sum" data-a="m15Summary" title="查看逐单派单记录">' + e(text) + '</button>'
  }
  function summaryHtml() {
    const list = listFor('blue')
    const { orders, accepted, avg, maxPer } = stats(list)
    const rows = orders.slice().reverse().map((t, i) => {
      const rounds = t.rounds.map(r => '<div class="m15Chips"><b>第 ' + r.no + ' 轮</b>' + r.invited.map(id => {
        const c = cand(t, id)
        const cls = c?.status === 'offered' || c?.status === 'selected' || (t.helper === id) ? ' ok' : ''
        return '<span class="' + cls.trim() + '">' + e(nameOf(id)) + '</span>'
      }).join('') + '</div>').join('') || '<span class="extMuted">0 人被邀请</span>'
      const first = t.firstOfferRound
      const offerC = t.candidates.find(c => c.round === first && ['offered', 'selected'].includes(c.status)) || (t.helper && cand(t, t.helper))
      const result = first != null
        ? '<span class="badge badge-ok">第 ' + first + ' 轮 · ' + e(nameOf(offerC?.id || t.helper || '')) + (t.helper ? ' 已选' : ' 报价') + '</span>'
        : t.stuck && t.stuck.kind !== 'offline' && !t.candidates.some(c => ['pending', 'offered'].includes(c.status))
          ? '<span class="badge badge-warn">无人接</span>' + (t.stuck.tips?.length ? '<div class="extMuted">' + e(t.stuck.tips[0]) + '</div>' : '')
          : '<span class="badge badge-muted">进行中</span>'
      return '<tr><td class="mono">' + (i + 1) + '</td><td>' + e(short(t)) + '<div class="extMuted">' + e(t.fee) + ' 积分 · ' + e(t.deadline) + '</div></td><td>' + rounds + '</td><td>' + result + '</td></tr>'
    }).join('')
    return '<div class="statGrid">' +
      '<div class="statCard"><b class="mono">' + (accepted.length ? avgText(avg) : '—') + ' 轮</b><small>平均第几轮有人接（' + accepted.length + ' 单）</small></div>' +
      '<div class="statCard"><b class="mono">' + maxPer + ' 人</b><small>实测每轮最多（上限 3）</small></div>' +
      '<div class="statCard"><b class="mono">' + accepted.length + ' / ' + orders.length + '</b><small>有人接 / 已发出</small></div>' +
      '</div><p class="extMuted">“有人接”指第一次有同学报价的轮次。没人接的单单独计数，不计入平均。</p>' +
      '<table class="ledgerTable m15Ledger"><thead><tr><th>#</th><th>委托</th><th>每轮问了谁</th><th>结果</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<div class="extFootNote">虚拟数据 · 虚拟积分 · 不使用任何真实学生信息</div>'
  }

  // ---------- 抽屉：排序明细 ----------
  function rankingHtml(t) {
    const rows = t.match?.rows || []
    const label = r => {
      const c = cand(t, r.id)
      if (r.excluded) return '<span class="badge badge-muted">' + e(EXCLUDE[r.excluded] || '暂不邀请') + '</span>'
      if (!c || !r.invited) return '<span class="extMuted">未问</span>'
      return ({ offered: '<span class="badge badge-ok">已报价</span>', selected: '<span class="badge badge-ok">已选中</span>', pending: '<span class="badge badge-warn">等待答复</span>', declined: '<span class="badge badge-bad">已婉拒</span>' })[c.status] ||
        (c.timeout ? '<span class="badge badge-warn">超时未回</span>' : '<span class="badge badge-muted">已结束</span>')
    }
    const source = r => {
      const c = cand(t, r.id)
      if (c?.simulated) return '模拟同学'
      return r.online ? '真人在线' : state.standIns ? '模拟同学' : '离线'
    }
    return '<section class="m15Rank"><h3>' + ic('route', 16) + '排序明细 ' + info(RULES_TEXT, '派单规则') + '</h3>' +
      '<table class="ledgerTable"><thead><tr><th class="num">#</th><th>同学</th><th>来源</th><th class="num">距 · 闲 · 意 · 信</th><th class="num">综合</th><th class="num">轮</th><th>结果</th></tr></thead><tbody>' +
      rows.map(r => '<tr' + (r.excluded ? ' class="m15Out"' : '') + '><td class="num mono">' + r.rank + '</td><td>' + e(nameOf(r.id)) + '</td><td>' + source(r) + '</td>' +
        '<td class="num mono">' + [r.factors?.dist, r.factors?.free, r.factors?.will, r.factors?.credit].map(n => n ?? '—').join(' · ') + '</td>' +
        '<td class="num mono">' + (r.score ?? '—') + '</td><td class="num mono">' + (r.round ?? '') + '</td><td>' + label(r) + '</td></tr>').join('') +
      '</tbody></table><div class="extFootNote">被排除的人只写类别，不写具体时间和地点 · 虚拟数据</div></section>'
  }

  // ---------- 渲染钩子：替换 11 的对话区、操作区、订单栏 ----------
  function wrap(name, make) {
    const orig = window[name]
    if (typeof orig !== 'function' || orig._m15) return
    const next = make(orig)
    next._m15 = true
    window[name] = next
  }
  wrap('stream', orig => function (t) {
    if (mine && hooked(t) && t.status !== 'draft') return ownerStream(t)
    return orig.apply(this, arguments)
  })
  wrap('matching', orig => function (t) {
    if (!hooked(t) && !(t && 'myRound' in t)) return orig.apply(this, arguments)
    if (mine) {
      if (String(switcher).startsWith('counter:')) return orig.apply(this, arguments)
      return ownerDock(t)
    }
    const html = orig.apply(this, arguments)
    const own = cand(t, me)
    const row = rowOf(t, me)
    if (own?.status !== 'pending' || !row?.reasonText) return html
    const why = '<p class="m15Why">' + ic('route', 14) + '<span>' + (t.myRound ? '第 ' + e(t.myRound) + ' 轮邀请 · ' : '') + '你被选中的原因：' + e(row.reasonText) + '</span></p>'
    const at = html.indexOf('</h3>')
    return at < 0 ? why + html : html.slice(0, at + 5) + why + html.slice(at + 5)
  })
  wrap('work', orig => function (t) {
    const html = orig.apply(this, arguments)
    return hooked(t) && mine && ['reconfirm', 'agreed', 'picked'].includes(t.status) && !edit ? html + simulatedHelperHint(t) : html
  })
  wrap('renderOrders', orig => function () {
    const ret = orig.apply(this, arguments)
    patchOrderBar()
    return ret
  })

  // ---------- 地图：只高亮本轮，标题说明开关 ----------
  function onMapRefresh(panel) {
    if (!panel || !state) return
    const t = state.task
    const r = mine && hooked(t) && t.status === 'matching' ? lastRound(t) : null
    for (const m of panel.querySelectorAll('.marker[data-id]')) {
      m.classList.remove('m15Round', 'm15Sim')
      if (!r || !r.invited.includes(m.dataset.id)) continue
      m.classList.add('m15Round')
      const c = cand(t, m.dataset.id)
      if (c?.simulated || (!state.online.includes(m.dataset.id) && state.standIns)) m.classList.add('m15Sim')
    }
    const small = panel.querySelector('.mapTitle h2 small')
    if (small && state.standIns) {
      small.innerHTML = state.people.length + ' 人 · ' + state.online.length + ' 真人在线 · 模拟同学已开 ' + info(STANDIN_TEXT, '什么是模拟同学')
      small.classList.add('m15MapNote')
    }
  }

  // ---------- 卡片点击：展开并联动地图路线 ----------
  function toggleCard(id) {
    expandedId = expandedId === id ? '' : id
    mapId = id
    if (state?.task) $('dock').innerHTML = work(state.task)
    refreshMap()
  }
  document.addEventListener('click', ev => {
    const el = ev.target.closest?.('[data-m15card]')
    if (!el || ev.target.closest('button,a,input,select,.infoTip')) return
    toggleCard(el.dataset.m15card)
  })

  async function setStandIns(on) {
    try {
      await api('campus-settings', { standIns: on })
      await refresh(true)
      tip(on ? '已开启模拟同学，正在派单' : '已关闭模拟同学')
      if (customOpen()) {
        window.TuntunExt.openDemoDrawer('15')
        $('drawer').querySelector('[data-a=m15StandIns][data-id=' + (on ? 'on' : 'off') + ']')?.focus()
      }
    } catch (err) {
      tip(err.message || '开关未能保存，请重试')
    }
  }
  const customOpen = () => $('drawer')?.open && $('drawer').querySelector('#extDemoBody')

  // ---------- 评审演示抽屉 ----------
  function renderDemo() {
    const on = !!state?.standIns
    return '<div class="demoSection">' +
      '<h3>' + ic('route', 16) + '第 15 题 · 需求匹配评分说明</h3>' +
      '<div class="demoCrit"><div><b>导师现场发 10 条求助，平均 3 轮内有人接</b><div class="extMuted">直接在输入框里发求助。订单栏显示“发起 N 单 · M 单有人接 · 平均 X 轮”，点开看逐单记录。</div></div><span class="badge">35 分</span></div>' +
      '<div class="demoCrit"><div><b>每轮不超过 3 人</b><div class="extMuted">没人报价自动扩圈，最多自动 3 轮，之后由发单人点“再问 3 人”。</div></div><span class="badge">25 分</span></div>' +
      '<div class="demoCrit"><div><b>排序理由可读</b><div class="extMuted">对话区说明为什么问这几个人；点候选卡看四个因子和意愿拆解；“豚豚协商过程”里有排序明细。</div></div><span class="badge">20 分</span></div>' +
      '<div class="demoCrit"><div><b>说明完整</b><div class="extMuted">一页说明、关键截图与源码包，全程只用虚构校园数据。</div></div><span class="badge badge-muted">20 分</span></div>' +
      '<div class="formulaBox">综合分 = round(0.35 × 距离 + 0.30 × 空闲 + 0.20 × 意愿 + 0.15 × 信用)<br>意愿 = 擅长 40 + 积分档位 35 / 15 / 0 + 历史接单率 × 25</div>' +
    '</div>' +
    '<div class="demoSection">' +
      '<div class="privRow"><span class="privName">' + ic('group', 16) + '模拟同学 ' + info(STANDIN_TEXT, '什么是模拟同学') + '</span>' +
        '<span class="seg"><button type="button" data-a="m15StandIns" data-id="on" data-v="yes" aria-pressed="' + on + '">开</button>' +
        '<button type="button" data-a="m15StandIns" data-id="off" data-v="no" aria-pressed="' + !on + '">关</button></span></div>' +
      '<p class="extMuted">本校园所有人共用这个开关。已登录的同学永远只由本人决定。</p>' +
    '</div>'
  }

  function onClick(a, id, b) {
    if (a === 'm15Info') {
      const box = b.closest('.infoTip')
      const pinned = !box.classList.contains('pinned')
      closeTips(box)
      box.classList.toggle('pinned', pinned)
      b.setAttribute('aria-expanded', String(pinned))
      placeTip(box)
      return true
    }
    if (a === 'm15Expand') { toggleCard(id); return true }
    if (a === 'm15StandIns') { void setStandIns(id === 'on'); return true }
    if (a === 'm15Summary') {
      window.TuntunExt.openCustomDrawer('派单汇总 · ' + listFor('blue').length + ' 单', summaryHtml(), null, 'ext-m15-summary')
      return true
    }
    if (a === 'askMore') { void send('askMore'); return true }
    return false
  }

  function onCustomDrawerRefresh(type) {
    if (type !== 'ext-m15-summary') return false
    const body = $('extCustomBody')
    if (body) body.innerHTML = summaryHtml()
    return true
  }

  // 「豚豚协商过程」抽屉追加排序明细；帮手看不到
  wrap('showDrawer', orig => function (type) {
    const ret = orig.apply(this, arguments)
    if (type === 'json' && mine && hooked(state?.task) && state.task.status !== 'draft') {
      $('drawer').querySelector('.drawerbody')?.insertAdjacentHTML('afterbegin', rankingHtml(state.task))
    }
    return ret
  })

  function onPeopleDrawer(body) {
    const infoMap = state?.matchInfo || {}
    for (const art of body.querySelectorAll('article[id^="person-"]')) {
      const id = art.id.slice('person-'.length)
      const x = infoMap[id]
      if (!x || art.querySelector('.m15Credit')) continue
      const line = document.createElement('p')
      line.className = 'm15Credit'
      line.innerHTML = '信用 <b class="mono">' + e(x.credit) + '</b>' + (x.newbie ? '（新手按 70 计）' : '') + ' · 历史接单 <b class="mono">' + Math.round(x.acceptRate * 100) + '%</b><small>（虚拟历史）</small>'
      art.querySelector('p')?.after(line)
    }
  }

  function onPrefsOpen(body) {
    const note = body.querySelector('.prefNote')
    if (note) note.innerHTML = '接单偏好怎样影响邀请 ' + info(PREFS_TEXT, '接单偏好怎样影响邀请')
  }

  window.TuntunExt?.register({
    id: '15',
    tabLabel: '15 · 需求匹配',
    title: '第 15 题 · 需求匹配',
    onMapRefresh,
    onClick,
    onCustomDrawerRefresh,
    onPeopleDrawer,
    onPrefsOpen,
    renderDemo
  })
})()
