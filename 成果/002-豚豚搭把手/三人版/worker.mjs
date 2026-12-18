import {parse,advise} from './saig.mjs'
import {room} from './room.mjs'
const html = null // HTML_ENTRY
const createEngine = null // ENGINE_ENTRY
const headers = {
  'cache-control':'private, no-store',
  'x-content-type-options':'nosniff',
  'referrer-policy':'no-referrer',
  'content-security-policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; frame-src 'self' about:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
}
const problem=(error,status)=>Response.json({error},{status,headers})
export default {
  async fetch(request,env,ctx){
    const url=new URL(request.url)
    try {
      if(url.pathname==='/'||url.pathname==='/index.html'){
        if(!['GET','HEAD'].includes(request.method))return problem('仅支持读取页面。',405)
        if(!html)return problem('请先构建页面。',503)
        return new Response(request.method==='HEAD'?null:html,{headers:{...headers,'content-type':'text/html; charset=utf-8'}})
      }
      if(!url.pathname.startsWith('/api/'))return problem('未找到接口。',404)
      if(!['POST','GET'].includes(request.method))return problem('请求方法有误。',405)
      const origin=request.headers.get('origin')
      if(((origin!==null||request.method==='POST') && origin!==url.origin) ||
        request.headers.get('sec-fetch-site')==='cross-site')return problem('请从本站页面操作。',403)
      if(request.method==='POST' && !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type')||'')){
        return problem('请使用 JSON 格式。',415)
      }
      const response=await room(request,env,ctx,createEngine)
      const secured=new Headers(response.headers)
      for(const [key,value] of Object.entries(headers))secured.set(key,value)
      return new Response(response.body,{status:response.status,headers:secured})
    }catch{
      return problem('服务暂时不可用，请稍后再试。',503)
    }
  }
}
