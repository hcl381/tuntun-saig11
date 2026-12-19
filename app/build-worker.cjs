'use strict'
// node build-worker.cjs <公网单文件 HTML 路径> <dist/server/index.js 路径>
const fs=require('node:fs')
const path=require('node:path')
const read=file=>fs.readFileSync(path.join(__dirname,file),'utf8')

// 构建时将本地 CJS 依赖静态绑定到闭包变量，线上无需 Node 或动态执行。
function wrapped(file,imports={}){
  const source=read(file).replace(/require\(['"]([^'"]+)['"]\)/g,(_,name)=>{
    if(!Object.hasOwn(imports,name))throw Error('未绑定依赖 '+name)
    return imports[name]
  })
  return `(function(){
    'use strict'
    const module={exports:{}}
    ${source}
    return module.exports
  })()`
}
function factory(){
  const map=wrapped('parse.cjs')
  const engine=wrapped('engine.cjs',{'./parse.cjs':'mapModule','./llm.cjs':'modelModule','node:crypto':'webCrypto'})
  return `const mapModule=${map}\n  function createEngine(env,beforeModel) {
    const webCrypto={randomUUID:()=>globalThis.crypto.randomUUID()}
    const modelModule={
      status:()=>({configured:!!env?.SAIG_API_KEY?.trim(),provider:'saig',model:'qwen4-max'}),
      parse:(raw,requester,context)=>parse(raw,env,beforeModel,requester,context),
      parsePreferences:(raw,me,previous,now)=>parsePreferences(raw,me,previous,env,beforeModel,now),
      advise:(profile,terms,fee,busy,context)=>advise(profile,terms,fee,env,beforeModel,busy,context)
    }
    return ${engine}
  }`
}
function bundle(html){
  if(!/<html\b/i.test(html))throw Error('缺少完整 HTML 页面')
  // 回归用：TUNTUN_BUILD_MODE=all|15 时改用统一站构建，验证第 11 题流程在新构建下不变
  const mode=process.env.TUNTUN_BUILD_MODE
  if(mode)return require('./build-app.cjs').source(mode,html)
  const worker=read('worker.mjs').replace(/^import .* from '\.\/(?:saig|room)\.mjs'\r?\n/gm,'')
  const engineEntry='const createEngine = null // ENGINE_ENTRY'
  const htmlEntry='const html = null // HTML_ENTRY'
  if(!worker.includes(engineEntry)||!worker.includes(htmlEntry))throw Error('请检查 Worker 入口')
  const source=['saig.mjs',...(fs.existsSync(path.join(__dirname,'campus.mjs'))?['campus.mjs']:[]),'room.mjs'].map(file=>read(file).replace(/^import .* from '\.\/campus\.mjs'\r?\n/gm,'').replace(/^export /gm,'')).join('\n')
  if(!/^async function room\(/m.test(source)||/^import /m.test(source+worker))throw Error('请检查 room 和 Worker 依赖')
  return source+'\n'+worker.replace(engineEntry,factory).replace(htmlEntry,()=> 'const html = '+JSON.stringify(html))+'\n'
}
if(require.main===module) {
  const [input,output]=process.argv.slice(2)
  if(!input||!output||path.resolve(input)===path.resolve(output))throw Error('需要两个不同的文件路径')
  const contents=bundle(fs.readFileSync(input,'utf8'))
  fs.mkdirSync(path.dirname(output),{recursive:true})
  fs.writeFileSync(output,contents)
  console.log('已构建 '+output+' · '+Buffer.byteLength(contents)+' 字节')
}
module.exports=bundle
module.exports.factory=factory
