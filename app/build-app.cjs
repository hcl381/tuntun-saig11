'use strict'
// 构建 006 豚豚搭把手续题应用（单文件 HTML + 独立 Worker）
// 用法：node build-app.cjs [--mode=11|12|15|all] [--out=dist/all]
const fs = require('node:fs')
const path = require('node:path')

const appDir = __dirname
const args = Object.fromEntries(
  process.argv.slice(2).map(arg => {
    const m = arg.match(/^--([^=]+)=(.*)$/)
    return m ? [m[1], m[2]] : [arg.replace(/^--/, ''), 'true']
  })
)
let mode = args.mode || 'all'
if (!['11', '12', '15', 'all'].includes(mode)) {
  throw Error('不支持的 mode，请使用 11 / 12 / 15 / all')
}

const read = file => fs.readFileSync(path.join(appDir, file), 'utf8')
const exists = file => fs.existsSync(path.join(appDir, file))
const asset = file => read('public/' + file)

const appJs = asset('app.js')
function part(from, to) {
  const start = appJs.indexOf(from)
  const end = appJs.indexOf(to, start)
  if (start < 0 || end < 0) throw Error('找不到 app.js 片段: ' + from)
  return appJs.slice(start, end)
}

function wrapped(file, imports = {}) {
  const source = read(file).replace(/require\(['"]([^'"]+)['"]\)/g, (_, name) => {
    if (!Object.hasOwn(imports, name)) throw Error('未绑定依赖 ' + file + ' -> ' + name)
    return imports[name]
  })
  return `(function(){\n'use strict'\nconst module={exports:{}}\n${source}\nreturn module.exports\n})()`
}

const include14 = () => mode === 'all' && exists('server/credit.mjs') && exists('server/credit-history.json')

function buildHtml() {
  const include12 = (mode === '12' || mode === 'all') && exists('public/ext-12.js')
  const include15 = (mode === '15' || mode === 'all') && exists('public/ext-15.js')
  const includeShell = mode !== '11' && exists('public/ext-shell.js')

  const codeParts = [
    asset('art.js'),
    asset('map.js'),
    part("'use strict'", 'const sites=['),
    part('function renderTop()', 'function compose()'),
    part('function humanText(', 'function terms('),
    part('let submitting=', 'function stream('),
    part('function render(keepForm=', 'function updateSingle('),
    asset('campus.js'),
    asset('preferences.js'),
    asset('negotiation.js')
  ]
  if (includeShell) {
    codeParts.push(`window.TUNTUN_SITE_MODE=${JSON.stringify(mode)};`)
    codeParts.push(asset('ext-shell.js'))
  }
  if (include12) codeParts.push(asset('ext-12.js'))
  if (include14() && exists('public/ext-14.js')) codeParts.push(asset('ext-14.js'))
  if (include15) codeParts.push(asset('ext-15.js'))

  const code = codeParts.join(';\n')
  const extraCss = mode !== '11' && exists('public/ext-kit.css')
    ? '<style>' + asset('ext-kit.css') + '</style>'
    : ''
  // 第 15 题名次尺的样式单独成文件，只进 15 和统一站
  const css15 = include15 && exists('public/ext-15.css') ? '<style>' + asset('ext-15.css') + '</style>' : ''

  return asset('index.html')
    .replace('三人互助站', '校园互助站')
    .replace(/<link rel="stylesheet" href="\/([^"]+)">/g, (_, file) => '<style>' + asset(file) + '</style>')
    .replace(/<script[^>]+src=[^>]*><\/script>/g, '')
    .replace('href="/" class="brand"', 'class="brand"')
    .replace('</head>', () => '<style>' + asset('campus.css') + '</style>' + extraCss + css15 + '</head>')
    .replace('</body>', () =>
      '<dialog id="prefs" aria-labelledby="prefsTitle"></dialog>' +
      '<dialog id="statusPicker" aria-labelledby="statusTitle"></dialog>' +
      '<script>' + code.replace(/<\/script/gi, '<\\/script') + '</script></body>'
    )
}

function buildWorker(html) {
  const worker = read('worker.mjs').replace(/^import .* from '\.\/(?:saig|room)\.mjs'\r?\n/gm, '')
  const engineEntry = 'const createEngine = null // ENGINE_ENTRY'
  const htmlEntry = 'const html = null // HTML_ENTRY'
  if (!worker.includes(engineEntry) || !worker.includes(htmlEntry)) {
    throw Error('请检查 worker.mjs 入口标记')
  }

  const map = wrapped('parse.cjs')
  const profilesExt = exists('server/profiles-ext.cjs') ? wrapped('server/profiles-ext.cjs') : 'null'
  const engine = wrapped('engine.cjs', {
    './parse.cjs': 'mapModule',
    './llm.cjs': 'modelModule',
    'node:crypto': 'webCrypto'
  })

  const includeGuard = (mode === '12' || mode === 'all') && exists('server/guard.mjs') && exists('server/guard-api.mjs')
  const includeMatch = (mode === '15' || mode === 'all') && exists('server/match.mjs') && exists('server/standin.mjs')

  const stripImportExport = src => src
    .replace(/^import\s+[\s\S]*?from\s+['"][^'"]+['"];?\r?\n/gm, '')
    .replace(/^export\s+(?=(?:async\s+)?function\b|const\b|let\b|class\b)/gm, '')

  const coreSources = ['saig.mjs', 'campus.mjs', 'room.mjs'].map(f => stripImportExport(read(f)))
  const extSources = []
  const wireLines = []

  if (includeGuard) {
    extSources.push(stripImportExport(read('server/guard.mjs')))
    extSources.push(stripImportExport(read('server/guard-api.mjs')))
    wireLines.push('room.guardApi = handleGuardApi;')
    wireLines.push('room.auditAdvice = (text, actorId, settings) => guard_checkOutput(text, guard_getProfile(actorId), settings);')
  }
  if (include14()) {
    extSources.push(stripImportExport(read('server/credit.mjs')))
    wireLines.push('room.credit = credit_install(' + read('server/credit-history.json') + ');')
  }
  if (includeMatch) {
    extSources.push(stripImportExport(read('server/match.mjs')))
    extSources.push(stripImportExport(read('server/standin.mjs')))
    // 第 15 题一套派单：钩子注入 11 的引擎；模拟同学开关的默认值统一站关、15 独立站开
    wireLines.push('room.matchHooks = standin_createHooks();')
    wireLines.push('room.matchHooks.standInsDefault = ' + JSON.stringify(mode === '15') + ';')
  }

  const factoryCode = [
    `const mapModule = ${map}`,
    `const profilesExtModule = ${profilesExt}`,
    `function createEngine(env, beforeModel) {`,
    `  const webCrypto = { randomUUID: () => globalThis.crypto.randomUUID() }`,
    `  const modelModule = {`,
    `    status: () => ({ configured: !!env?.SAIG_API_KEY?.trim(), provider: 'saig', model: 'qwen4-max' }),`,
    `    parse: (raw, requester, context) => parse(raw, env, beforeModel, requester, context),`,
    `    parsePreferences: (raw, me, previous, now) => parsePreferences(raw, me, previous, env, beforeModel, now),`,
    `    advise: (profile, terms, fee, busy, context) => advise(profile, terms, fee, env, beforeModel, busy, context)`,
    `  }`,
    `  const engineApi = ${engine}`,
    `  if (room.matchHooks) engineApi.install(room.matchHooks)`,
    `  return engineApi`,
    `}`
  ].join('\n')

  const allCode = [
    ...coreSources,
    factoryCode,
    ...extSources,
    ...wireLines,
    worker.replace(engineEntry, () => '// factory attached above').replace(htmlEntry, () => 'const html = ' + JSON.stringify(html))
  ].join('\n')

  if (/^\s*import\s+/m.test(allCode)) {
    throw Error('构建产物仍包含未剥离的 import 语句')
  }
  return allCode + '\n'
}

// 测试可直接取构建产物源码：require('./build-app.cjs').source('15')
module.exports = {
  source(m = 'all', page) {
    const saved = mode
    mode = m
    try { return buildWorker(page ?? buildHtml()) } finally { mode = saved }
  },
  html(m = 'all') {
    const saved = mode
    mode = m
    try { return buildHtml() } finally { mode = saved }
  }
}
if (require.main === module) {
  const outDir = path.resolve(appDir, args.out || path.join('dist', mode))
  const html = buildHtml()
  const workerCode = buildWorker(html)
  fs.mkdirSync(path.join(outDir, 'server'), { recursive: true })
  fs.writeFileSync(path.join(outDir, 'index.html'), html)
  fs.writeFileSync(path.join(outDir, 'server', 'index.js'), workerCode)
  console.log(`已构建 mode=${mode} -> ${path.join(outDir, 'server', 'index.js')} (${Buffer.byteLength(workerCode)} 字节, html ${Buffer.byteLength(html)} 字节)`)
}
