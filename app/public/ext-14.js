// 第 14 题 · 同学档案、评价卡和评审演示共用同一份公开规则。
(function () {
  'use strict'
  let token, data, fetchedAt, loading, failed
  const ui = { rules: false, open: new Set() }
  window.TuntunCredit = { ready: () => token === session && !!data }

  function checkSession() {
    if (token === session) return
    token = session
    data = loading = null
    failed = ui.rules = false
    ui.open.clear()
  }

  function refresh() {
    if (loading) return
    const current = token
    loading = api('credit').then(result => {
      if (current !== session) return
      data = result
      fetchedAt = Date.now()
      failed = false
    }, () => {
      if (current === session) failed = true
    }).then(() => {
      if (current !== session) return
      loading = null
      const body = $('drawer').querySelector('.drawerbody')
      if (drawer === 'people' && body) paint(body)
      if ($('creditDemo')) $('creditDemo').innerHTML = demoResult()
    })
  }

  const badge = (kind, text) => '<span class="badge badge-' + kind + '">' + e(text) + '</span>'
  const status = () => '<div class="extMuted">' + (failed ? '信用数据暂时取不到' : '正在读取信用数据…') + '</div>'
  const owner = id => e(person(id).owner)

  // 只读明细里的交易事实，独立核对服务器的汇总。四舍五入只发生在最后一步。
  function recount(rows) {
    const { wFulfil, wStars, starMax, newbieBelow } = data.rule
    let n = 0, h = 0, late = 0, m = 0, stars = 0
    for (const row of rows) {
      if (!row.kept) continue
      n++
      if (row.role === 'helper') {
        h++
        if (row.done === 'late' || row.done === 'undelivered') late++
      }
      if (row.got != null) { m++; stars += row.got }
    }
    if (n < newbieBelow || !m) return null
    const num = wFulfil * ((h || 1) - late) * m + (wStars / starMax) * stars * (h || 1)
    const den = (h || 1) * m
    return Math.floor((2 * num + den) / (2 * den))
  }

  function evidence() {
    const { pair, empty, sybil } = data.groups
    function group(type, id, text, extra) {
      return '<div class="demoCrit"><div>' + badge('bad', type) + ' ' + extra +
        '<div>' + e(text.replace(/^[①②③]\s*/, '')) + '</div></div>' +
        button('creditEvidence', '看证据', id, 'demoLink') + '</div>'
    }
    const [a] = pair, [b] = empty, [c] = sybil
    return '<section class="demoSection" id="creditEvidence"><h3>识别到的刷分</h3>' +
      '<div class="extMuted">每类列举一例，全部记录见同学的信用明细。</div>' +
      (a ? group('① 同两人反复 · ' + pair.length + ' 组', a.a, a.text, owner(a.a) + '、' + owner(a.b)) : '') +
      (b ? group('② 空单 · ' + empty.length + ' 单', b.who[0], b.text, b.who.map(owner).join('、')) : '') +
      (c ? group('③ 新号扎堆 · ' + sybil.length + ' 组', c.target, c.text,
        '<div class="extMuted">注册日期 · ' + c.accounts.map(a => '<span>' + owner(a.id) + ' ' + e(a.joined) + '</span>').join('、') + '</div>') : '') +
      '</section>'
  }

  function rules() {
    return '<details data-credit-rules' + (ui.rules ? ' open' : '') + '><summary>信用规则 · 公开<small>' +
      e(data.counts.history) + ' 条历史单 + 本校园实时 ' + e(data.counts.live) + ' 单</small></summary>' +
      data.ruleText.map(t => '<div>' + e(t) + '</div>').join('') + evidence() + '</details>'
  }

  function ledger(rows) {
    return '<table class="ledgerTable"><thead><tr>' +
      ['日期', '对方', '我是', '积分', '按约', '收到', '计入'].map(title => '<th>' + title + '</th>').join('') +
      '</tr></thead><tbody>' + rows.map(r => {
        const done = { onTime: '按时', late: '晚 ' + e(r.lateMin) + ' 分', undelivered: '未送达' }[r.done] || '—'
        const src = r.src === 'h' ? '<span class="srcTag srcTag-rule">历史</span>' : '<span class="srcTag srcTag-human">实时</span>'
        const why = r.flags.map(f => f.text).join('；')
        return '<tr><td>' + e(r.day.slice(5)) + (r.time ? '<br>' + e(r.time) : '') + '<br>' + src +
          '</td><td>' + owner(r.with) + '</td><td>' + (r.role === 'helper' ? '帮手' : '发单') + '</td><td>' +
          e(r.fee) + '</td><td>' + done + '</td><td>' + (r.got == null ? '未评' : e(r.got) + ' 星') +
          '</td><td>' + (r.kept ? badge('ok', '计入') : badge('bad', '不计')) + '</td></tr>' +
          (why ? '<tr><td colspan="7">' + badge('bad', why) + '</td></tr>' : '')
      }).join('') + '</tbody></table>'
  }

  function detail(p) {
    const { wFulfil, wStars, starMax, newbieBelow } = data.rule
    const { h, late, m, stars, n, score, rows, num, den } = p
    const rate = h ? (h - late) / h : 1
    const percent = (rate * 100).toFixed(2) + '%'
    const avg = m ? (stars / m).toFixed(2) : '未评'
    const actual = recount(rows)
    const stat = (title, value) => '<div class="statCard"><b>' + e(value) + '</b><small>' + title + '</small></div>'
    const lines = [
      h ? '接单 ' + h + '，违约 ' + late + ' → 履约率 = 1 − ' + late + ' ÷ ' + h + ' = ' + percent : '未接单，履约按 100% 计',
      m ? '收到评价 ' + m + ' 次，共 ' + stars + ' 星 → 均分 = ' + stars + ' ÷ ' + m + ' ≈ ' + avg : '尚未收到评价，不计算均分'
    ]
    if (p.newbie) {
      lines.push((n < newbieBelow ? '计入不足 ' + newbieBelow + ' 单' : '尚无评价') + '，新人派单按 ' + p.dispatch + ' 计')
    } else {
      lines.push('信用分 = ' + wFulfil + ' × ' + percent + ' + ' + wStars + ' × ' + avg + ' ÷ ' + starMax +
        ' ≈ ' + (wFulfil * rate).toFixed(2) + ' + ' + (wStars * stars / m / starMax).toFixed(2) + ' ≈ ' + (num / den).toFixed(2) + ' → ' + score)
      lines.push('精确值：' + num + ' ÷ ' + den + '（仅最后取整）')
    }
    return '<div class="extMuted">注册于 ' + e(p.joined) + ' · 共 ' + rows.length + ' 单，计入 ' + e(n) + ' 单</div>' +
      '<div class="statGrid">' + stat('履约率', h ? (h - late) + '/' + h : '100%') +
      stat('均分', m ? stars + '/' + m : '未评') + stat('信用分', score ?? '新人') + '</div>' +
      '<div class="formulaBox">' + lines.map(e).join('<br>') + '</div>' +
      badge(actual === score ? 'ok' : 'bad', '按下表重算：' + (actual ?? '新人') + (actual === score ? '，与系统一致' : '，与系统不一致')) +
      ledger(rows)
  }

  function profile(id, p) {
    const dropped = p.rows.length - p.n
    const title = p.newbie ? badge('muted', '新人') + ' · 计入 ' + e(p.n) + ' 单 · 派单按 ' + e(p.dispatch) + ' 计' :
      '信用 <strong class="mono">' + e(p.score) + '</strong>·' +
      (p.h ? '接单按时 ' + (p.h - p.late) + '/' + e(p.h) : '未接单（履约按 100% 计）') +
      '·均分 ' + (p.stars / p.m).toFixed(2) + '（' + e(p.m) + '次评价）'
    return '<details data-c14="' + e(id) + '"' + (ui.open.has(id) ? ' open' : '') +
      '><summary><small>' + title + (dropped ? ' ' + badge('bad', '不计 ' + dropped + ' 单') : '') +
      '</small><span class="demoLink">看算法</span></summary>' + detail(p) + '</details>'
  }

  function paint(body) {
    const firstLoad = body.querySelector('[data-credit-status]') && !body.querySelector('[data-c14]')
    const top = body.scrollTop
    body.querySelectorAll('[data-credit-rules],[data-c14],[data-credit-status]').forEach(el => el.remove())
    if (!data || failed) body.insertAdjacentHTML('afterbegin', '<div data-credit-status>' + status() + '</div>')
    if (!data) return
    body.insertAdjacentHTML('afterbegin', rules())
    for (const art of body.querySelectorAll('article[id^="person-"]')) {
      const id = art.id.slice(7)
      if (!data.people[id]) continue
      const bar = art.querySelector('.peerActions')
      if (bar) bar.insertAdjacentHTML('beforebegin', profile(id, data.people[id]))
      else art.insertAdjacentHTML('beforeend', profile(id, data.people[id]))
    }
    for (const el of body.querySelectorAll('[data-credit-rules],[data-c14]')) {
      el.ontoggle = () => {
        if (!el.isConnected) return
        const id = el.dataset.c14
        if (!id) ui.rules = el.open
        else if (el.open) ui.open.add(id)
        else ui.open.delete(id)
      }
    }
    body.scrollTop = top
    if (firstLoad) body.querySelector('article.highlight')?.scrollIntoView({ block: 'center' })
  }

  function onPeopleDrawer(body) {
    checkSession()
    paint(body)
    if (!data || Date.now() - fetchedAt > 5000) refresh()
  }

  let rated
  function onRender() {
    checkSession()
    $('creditVerdict')?.remove()
    const verdict = state?.creditVerdict
    const snapshot = verdict && JSON.stringify([state.task?.ratings, verdict])
    if (snapshot && snapshot !== rated) fetchedAt = 0
    rated = snapshot
    if (!verdict || !['rating', 'done'].includes(state.task?.status)) return
    const text = (verdict.kept ? '按公开规则，这单计入双方信用。' : '这单不计入信用：') + verdict.texts.join('；')
    $('dock').querySelector('.rate')?.insertAdjacentHTML('afterend', '<div id="creditVerdict" class="extMuted">' + e(text) + '</div>')
  }

  function demoResult() {
    if (!data || failed || loading) return status()
    const all = Object.values(data.people)
    const count = all.filter(p => recount(p.rows) === p.score).length
    return badge(count === all.length ? 'ok' : 'bad', '页面按公开公式用明细重算 ' + all.length + ' 人：' + count + '/' + all.length + ' 与系统一致') +
      '<div class="demoActs">' + button('creditRandom', '抽一位同学看算法') + button('creditGroups', '看 3 种刷分证据') + '</div>'
  }

  function renderDemo() {
    checkSession()
    refresh()
    const criteria = [
      ['按明细手算一位同学的信用分，核对公开公式。', 35],
      ['逐项查看同两人反复、空单、新号扎堆的证据。', 30],
      ['展开同学档案，查看每单的评价和计入原因。', 15],
      ['对照信用规则说明，核验新人和违约的处理。', 20]
    ]
    return '<section class="demoSection"><h3>互评与信用</h3>' +
      criteria.map(([text, points]) => '<div class="demoCrit"><span>' + text + '</span><strong>' + points + ' 分</strong></div>').join('') +
      '<div id="creditDemo" class="demoCrit">' + demoResult() + '</div></section>' +
      '<section class="demoSection"><h3>现场试法</h3>' +
      '<div class="demoCrit">1. 两个窗口用同一个新校园码，分别登录小满和阿远，关闭模拟同学。</div>' +
      '<div class="demoCrit">2. 小满选定阿远，跑腿费设为 8 积分。选定满 3 分钟后再送达，签收评 3 星，查看阿远的分数变化。</div>' +
      '<div class="demoCrit">3. 两人再快速走完一单，查看评价卡上的 ① 和 ② 两条不计入原因。</div></section>' +
      '<div class="extFootNote">信用分只用于豚豚互助的派单和同学档案，不导出，不对外提供。</div>'
  }

  function onClick(action, id) {
    if (!['creditRandom', 'creditGroups', 'creditEvidence'].includes(action)) return false
    if (!window.TuntunCredit.ready()) return true
    if (action === 'creditGroups') {
      ui.rules = true
      showDrawer('people')
      $('creditEvidence')?.scrollIntoView({ block: 'start' })
    } else {
      if (action === 'creditRandom') {
        const ids = Object.keys(data.people).filter(key => !data.people[key].newbie)
        if (!ids.length) { tip('暂无已出分的同学'); return true }
        id = ids[Math.floor(Math.random() * ids.length)]
      }
      ui.open.add(id)
      showDrawer('people', id)
      $('person-' + id)?.scrollIntoView({ block: 'start' })
    }
    return true
  }

  window.TuntunExt.register({
    id: '14', tabLabel: '14 · 互评信用', title: '第 14 题 · 互评与信用',
    onPeopleDrawer, onClick, onRender, renderDemo
  })
})()
