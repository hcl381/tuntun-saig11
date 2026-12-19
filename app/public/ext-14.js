// 第 14 题 · 同学档案、评价卡和评审演示共用同一份公开规则。
(function () {
  'use strict'
  let token, data, fetchedAt, loading, failed
  const ui = { tab: 'all', pinnedTip: null, highlight: null, open: new Set() }
  window.TuntunCredit = { ready: () => token === session && !!data }

  function checkSession() {
    if (token === session) return
    token = session
    data = loading = null
    failed = false
    resetView()
    $('creditRulesDialog')?.close()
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
      updateRules()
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

  const stat = (value, label, extra = '') =>
    '<div class="statCard"><b class="mono">' + e(value) + '</b><small>' + e(label) + extra + '</small></div>'

  function categories() {
    const { pair, empty, sybil } = data.groups
    return [
      { label: '① 同两人反复', short: '反复', unit: '组', items: pair },
      { label: '② 空单', short: '空单', unit: '单', items: empty },
      { label: '③ 新号扎堆', short: '新号扎堆', unit: '组', items: sybil }
    ]
  }

  function evidence() {
    function card(label, item) {
      const ids = item.who || (item.target ? [item.target] : [item.a, item.b])
      const chips = item.accounts?.map(a => '<span class="c14Chip">' + owner(a.id) +
        ' <span class="mono">' + e(a.joined) + '</span></span>').join('')
      return '<section class="demoSection c14EvidenceCard"><div class="c14Row">' + badge('bad', label) +
        '<strong>' + ids.map(owner).join('、') + '</strong>' + button('creditEvidence', '核对明细', ids[0], 'demoLink') +
        '</div><div>' + e(item.text.replace(/^[①②③]\s*/, '')) + '</div>' +
        (chips ? '<div class="c14Chips"><span class="extMuted">注册日期</span>' + chips + '</div>' : '') + '</section>'
    }
    const groups = categories()
    const cards = groups.flatMap(g => g.items.map(item => card(g.label, item))).join('')
    return '<section id="creditEvidence"><div class="statGrid">' +
      groups.map(g => stat(g.items.length + ' ' + g.unit, g.label)).join('') + '</div>' +
      (cards || '<div class="extMuted">暂未识别到异常刷分。</div>') + '</section>'
  }

  function alertBar(active) {
    if (!active.length) return ''
    const counts = active.map(g => g.short + g.items.length + g.unit).join('·')
    return '<div class="c14Alert c14Row">' + ic('shield', 15) +
      '<div><strong>已识别' + active.length + '类异常刷分</strong><span>（' + counts + '）</span></div>' +
      button('creditTab', '查看证据', 'fraud', 'demoLink') + '</div>'
  }

  function subtitle() {
    if (!data) return ''
    const { ruleText, counts } = data
    const dates = ruleText.at(-1).match(/历史单（([^，）]+)/)?.[1]
    return e(counts.history) + ' 条虚拟历史单' + (dates ? '（' + e(dates) + '）' : '') +
      '<i> · </i><span>本校园实时 ' + e(counts.live) + ' 单 · 北京时间</span>'
  }

  function rules() {
    if (!data) return status()
    const { ruleText, rule } = data
    const formula = '信用分 = ' + rule.wFulfil + ' × 履约率 + ' + rule.wStars + ' × 均分 ÷ ' + rule.starMax
    const numbered = ruleText.slice(1, 5).map((text, i) => {
      const [, title, rest] = text.match(/^\d+\. (.+?)([： ].*)$/)
      return '<li><b class="mono">' + (i + 1) + '</b><div><strong>' + e(title) + '</strong>' + e(rest) + '</div></li>'
    }).join('')
    const cards = ruleText.filter(text => /^[①②③]/.test(text)).map(text => {
      const [title, content] = text.split('：')
      return '<div class="demoSection">' + badge('bad', title) + '<div>' + e(content) + '</div></div>'
    }).join('')
    return '<div class="formulaBox"><strong>' + e(formula) + '</strong>，' + e(ruleText[5].split('，').at(-1)) +
      '<div>' + e(ruleText[6].replace(/^\d+\. /, '').replace('"新人"', '“新人”')) + '</div></div>' +
      '<h3>计分口径</h3><ol>' + numbered + '</ol>' +
      '<h3>防刷分 · 三种不计入情况</h3><div class="extMuted">不扣分，命中的单对双方都不计。</div><div class="c14RulesGrid">' + cards + '</div>'
  }

  function updateRules() {
    const dialog = $('creditRulesDialog')
    if (!dialog?.open) return
    const body = dialog.querySelector('.c14RulesBody')
    const top = body.scrollTop
    dialog.querySelector('header .extMuted').innerHTML = subtitle()
    body.innerHTML = rules()
    body.scrollTop = top
  }

  function openRules() {
    let dialog = $('creditRulesDialog')
    if (!dialog) {
      dialog = document.createElement('dialog')
      dialog.id = 'creditRulesDialog'
      dialog.setAttribute('aria-labelledby', 'creditRulesTitle')
      dialog.innerHTML = '<header><div class="c14Row"><h2 id="creditRulesTitle">' + ic('shield', 18) +
        '信用规则 · 公开</h2>' + button('creditRulesClose', ic('close') + '<span class="sr">关闭</span>') +
        '</div><div class="extMuted"></div></header><div class="c14RulesBody" tabindex="0"></div><footer class="c14Row">' +
        '<span class="extMuted">信用分只用于豚豚互助，不导出，不对外提供</span>' +
        button('creditRulesClose', '我知道了', '', 'primary') + '</footer>'
      dialog.addEventListener('click', ev => {
        if (ev.target !== dialog) return
        const r = dialog.getBoundingClientRect()
        if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) dialog.close()
      })
      document.body.append(dialog)
    }
    const opener = document.activeElement
    dialog.onclose = () => {
      if (!opener.isConnected) {
        const target = $('drawer').open ? '#drawer .setPet' : '#creditVerdict [data-a=creditRulesOpen]'
        document.querySelector(target)?.focus({ preventScroll: true })
      }
    }
    dialog.showModal()
    updateRules()
    dialog.querySelector('.c14RulesBody').scrollTop = 0
    if (!data || failed || Date.now() - fetchedAt > 5000) refresh()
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

  function detail(id, p) {
    const { wFulfil, wStars, starMax, newbieBelow } = data.rule
    const { h, late, m, stars, n, score, rows, num, den } = p
    const rate = h ? (h - late) / h : 1
    const percent = (rate * 100).toFixed(2) + '%'
    const avg = m ? (stars / m).toFixed(2) : '未评'
    const actual = recount(rows)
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
    const info = '<span class="infoTip c14Info"><button type="button" class="infoBtn" data-a="c14Info" data-id="' + e(id) +
      '" aria-label="信用分计算明细" aria-expanded="false" aria-describedby="c14Formula-' + e(id) + '">' + ic('info', 15) +
      '</button><span class="infoPop c14FormulaPop mono" role="tooltip" id="c14Formula-' + e(id) + '">' +
      lines.map(e).join('<br>') + '</span></span>'
    return '<div class="extMuted">注册于 ' + e(p.joined) + ' · 共 ' + rows.length + ' 单，计入 ' + e(n) + ' 单</div>' +
      '<div class="statGrid">' + stat(Number((rate * 100).toFixed(1)) + '%', '履约率 · ' + (h ? (h - late) + '/' + h : '未接单')) +
      stat(avg, m ? '均分 · ' + stars + '星/' + m + '评' : '均分') +
      stat(score ?? '新人', p.newbie ? '派单按 ' + p.dispatch + ' 计' : '信用分', info) + '</div>' +
      '<div class="c14Row">' + badge(actual === score ? 'ok' : 'bad', '按下表重算：' + (actual ?? '新人') +
      (actual === score ? '，与系统一致' : '，与系统不一致')) +
      button('creditRulesOpen', '信用规则', '', 'demoLink') + '</div>' + ledger(rows)
  }

  function profile(id, p) {
    const dropped = p.rows.length - p.n
    const title = p.newbie ? badge('muted', '新人') + ' · 计入 ' + e(p.n) + ' 单 · 派单按 ' + e(p.dispatch) + ' 计' :
      '信用 <strong class="mono">' + e(p.score) + '</strong>·' +
      (p.h ? '接单按时 ' + (p.h - p.late) + '/' + e(p.h) : '未接单（履约按 100% 计）') +
      '·均分 ' + (p.stars / p.m).toFixed(2) + '（' + e(p.m) + '次评价）'
    return '<details data-c14="' + e(id) + '"' + (ui.open.has(id) ? ' open' : '') +
      '><summary><small>' + title + (dropped ? ' ' + badge('bad', '不计 ' + dropped + ' 单') : '') +
      '</small><span class="demoLink"><span>看明细</span><span>收起</span></span></summary>' + detail(id, p) + '</details>'
  }

  function unpin(box = document.querySelector('.c14Info.pinned')) {
    ui.pinnedTip = null
    if (!box) return
    box.classList.remove('pinned')
    box.classList.add('quiet')
    box.querySelector('button').setAttribute('aria-expanded', 'false')
  }

  function place(box) {
    if (!box?.isConnected) return
    const btn = box.querySelector('button'), pop = box.querySelector('.infoPop')
    const r = btn.getBoundingClientRect()
    const clip = box.closest('.drawerbody').getBoundingClientRect()
    if (r.bottom <= clip.top || r.top >= clip.bottom || !r.width) return unpin(box)
    const grid = box.closest('.statGrid').getBoundingClientRect()
    const below = innerHeight - r.bottom, above = grid.top
    if (above >= pop.scrollHeight + 20) {
      pop.style.maxHeight = ''
      pop.style.left = Math.max(12, Math.min(innerWidth - pop.offsetWidth - 12, grid.left + (grid.width - pop.offsetWidth) / 2)) + 'px'
      pop.style.top = grid.top - pop.offsetHeight - 6 + 'px'
      return
    }
    pop.style.maxHeight = Math.max(0, Math.max(below, r.top) - 18) + 'px'
    pop.style.left = Math.max(12, Math.min(innerWidth - pop.offsetWidth - 12, r.left + r.width / 2 - pop.offsetWidth / 2)) + 'px'
    pop.style.top = (below >= pop.offsetHeight + 18 || below >= r.top ? r.bottom + 6 : r.top - pop.offsetHeight - 6) + 'px'
  }

  function pin(box) {
    box.classList.remove('quiet')
    box.classList.add('pinned')
    const btn = box.querySelector('button')
    ui.pinnedTip = btn.dataset.id
    btn.setAttribute('aria-expanded', 'true')
    place(box)
  }

  function activeTip() {
    return document.querySelector('.c14Info.pinned') || document.querySelector('.c14Info:not(.quiet):is(:hover,:focus-within)')
  }

  // 第 15 题在 document 监听通用 infoTip；窗口捕获阶段先处理本题的弹层。
  window.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return
    const dialog = $('creditRulesDialog'), box = activeTip()
    if (dialog?.open) dialog.close()
    else if (box) unpin(box)
    else return
    ev.preventDefault()
    ev.stopPropagation()
  }, true)
  window.addEventListener('click', ev => {
    const box = document.querySelector('.c14Info.pinned')
    if (box && !box.contains(ev.target)) unpin(box)
  }, true)
  for (const event of ['mouseover', 'focusin']) {
    window.addEventListener(event, ev => {
      const box = ev.target.closest?.('.c14Info')
      if (!box) return
      if (ui.pinnedTip && !box.classList.contains('pinned')) box.classList.add('quiet')
      else if (!box.contains(ev.relatedTarget)) box.classList.remove('quiet')
      place(box)
    })
  }
  window.addEventListener('resize', () => place(activeTip()))

  function paint(body) {
    const firstLoad = !!body.querySelector('[data-credit-status]')
    const top = body.scrollTop
    const head = $('drawer').querySelector('.head')
    if (!head.querySelector('.setPet')) {
      head.lastElementChild.insertAdjacentHTML('beforebegin', button('creditRulesOpen', ic('shield', 14) + '信用规则', '', 'setPet'))
      body.insertAdjacentHTML('beforebegin', '<div class="prefTabs" role="tablist" aria-label="同学档案"></div>')
      body.addEventListener('scroll', () => place(activeTip()))
    }
    const active = data ? categories().filter(g => g.items.length) : []
    const tab = (id, text) => '<button type="button" role="tab" data-a="creditTab" data-id="' + id +
      '" aria-selected="' + (ui.tab === id) + '">' + text + '</button>'
    body.previousElementSibling.innerHTML = tab('all', '全部同学 ' + state.people.length) +
      tab('fraud', '异常与刷分' + (data ? badge(active.length ? 'bad' : 'muted', active.length ? active.length + ' 类' : '0') : ''))
    body.querySelectorAll('.c14Alert,#creditEvidence,[data-c14],[data-credit-status]').forEach(el => el.remove())
    if (!data || failed) body.insertAdjacentHTML('afterbegin', '<div data-credit-status>' + status() + '</div>')
    const fraud = ui.tab === 'fraud'
    if (data) body.insertAdjacentHTML('afterbegin', fraud ? evidence() : alertBar(active))
    for (const art of body.querySelectorAll('article[id^="person-"]')) {
      const id = art.id.slice(7)
      art.hidden = fraud
      art.classList.toggle('highlight', ui.highlight === id)
      if (fraud || !data?.people[id]) continue
      const bar = art.querySelector('.peerActions')
      if (bar) bar.insertAdjacentHTML('beforebegin', profile(id, data.people[id]))
      else art.insertAdjacentHTML('beforeend', profile(id, data.people[id]))
      const detail = art.querySelector('[data-c14]')
      detail.ontoggle = () => {
        if (!detail.isConnected) return
        if (detail.open) ui.open.add(id)
        else {
          ui.open.delete(id)
          if (ui.pinnedTip === id) unpin()
        }
        place(activeTip())
      }
    }
    body.scrollTop = top
    if (firstLoad && !ui.pinnedTip) body.querySelector('article.highlight')?.scrollIntoView({ block: 'center' })
    if (ui.pinnedTip) {
      const box = $('person-' + ui.pinnedTip)?.querySelector('.c14Info')
      if (box) {
        // 外壳在扩展挂载后恢复抽屉滚动位置，再读取锚点坐标。
        queueMicrotask(() => {
          if (box.isConnected && ui.pinnedTip === box.querySelector('button').dataset.id) pin(box)
        })
      } else unpin()
    }
  }

  function resetView() {
    ui.tab = 'all'
    ui.highlight = ui.pinnedTip = null
    ui.open.clear()
  }
  $('drawer').addEventListener('close', resetView)

  function onPeopleDrawer(body, id) {
    checkSession()
    if (id) {
      ui.tab = 'all'
      ui.highlight = id
    }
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
    const kind = !verdict.kept ? 'bad' : verdict.texts.length ? 'warn' : 'ok'
    $('dock').querySelector('.rate')?.insertAdjacentHTML('afterend', '<div id="creditVerdict" class="c14Row badge-' + kind + '">' +
      ic('shield', 15) + '<span>' + e(text) + '</span>' + (!verdict.kept ? button('creditRulesOpen', '看规则', '', 'demoLink') : '') + '</div>')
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

  function onClick(action, id, b) {
    if (action === 'creditRulesOpen') { openRules(); return true }
    if (action === 'creditRulesClose') { $('creditRulesDialog').close(); return true }
    if (action === 'c14Info') {
      const box = b.closest('.c14Info')
      if (ui.pinnedTip === id) unpin(box)
      else pin(box)
      return true
    }
    if (action === 'creditTab' || action === 'creditGroups') {
      ui.tab = action === 'creditGroups' ? 'fraud' : id
      ui.highlight = null
      showDrawer('people')
      $('drawer').querySelector('.drawerbody').scrollTop = 0
      $('drawer').querySelector('.prefTabs [aria-selected=true]').focus({ preventScroll: true })
      return true
    }
    if (!['creditRandom', 'creditEvidence'].includes(action)) return false
    if (!window.TuntunCredit.ready()) return true
    if (action === 'creditRandom') {
      const ids = Object.keys(data.people).filter(key => !data.people[key].newbie)
      if (!ids.length) { tip('暂无已出分的同学'); return true }
      id = ids[Math.floor(Math.random() * ids.length)]
    }
    ui.open.add(id)
    showDrawer('people', id)
    const art = $('person-' + id)
    art?.scrollIntoView({ block: 'start' })
    art?.querySelector('summary')?.focus({ preventScroll: true })
    return true
  }

  window.TuntunExt.register({
    id: '14', tabLabel: '14 · 互评信用', title: '第 14 题 · 互评与信用',
    onPeopleDrawer, onClick, onRender, renderDemo
  })
})()
