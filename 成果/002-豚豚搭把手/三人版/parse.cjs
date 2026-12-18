'use strict'
// 只抽取明示信息。没有积分单位的纯数字不按报价处理。
const chinese = '零一二三四五六七八九'
const number = '[0-9零〇一二两三四五六七八九十百]+'
function value(text) {
  if (/^\d+$/.test(text)) return Number(text)
  const parts = text.replaceAll('两','二').replaceAll('〇','零').split('十')
  if (parts.length === 2 && parts.every(p => !p || (p.length === 1 && chinese.includes(p)))) {
    return (parts[0] ? chinese.indexOf(parts[0]) : 1) * 10 + (parts[1] ? chinese.indexOf(parts[1]) : 0)
  }
  return parts[0].length === 1 && parts.length === 1 ? chinese.indexOf(parts[0]) : NaN
}
const cost = new RegExp('(?:我?愿意(?:支付|给你?|出|付)?|(?:预算|跑腿费|感谢费|酬谢|酬劳|报酬|费用|小费)(?:是|为|[:=])?|可以给|我给|支付|给你|给|出|付)?\\s*([+\\-]?' + number + '(?:\\.\\d+)?)\\s*(?:个)?(?:虚拟)?积分')
const clock = '(?:今天|明天|后天|今晚|今早|明早)?(?:早上|上午|中午|下午|傍晚|晚上)?' + number + '(?::\\d{1,2}|点(?:半|一刻|三刻|' + number + '分?)?|时(?:' + number + '分)?)(?:之?前|左右|准时)?'
const duration = '(?:半个?小时|' + number + '个?半?小时(?:' + number + '分钟?)?|' + number + '(?:分钟|刻钟))(?:以内|之内|内|后)?'
const time = new RegExp('(?:请在|希望在|最晚|截至|在)?(' + duration + '|' + clock + ')')
const target = /(?:帮我)?(?:送到|送至|送去|放到|放在|带到|带去|拿到|交到|交给|送往|送来|送我到|送回|送达|(?:交接地点|收货地|交接点)[:为]?)\s*([^,。;、!?\n]{1,40})/
const explicitFee = new RegExp('(?:积分|预算|跑腿费|报酬|费用)[:为是]?\\s*([+\\-]?' + number + '(?:\\.\\d+)?)\\s*(?:分)?(?=[,。;、!?\\n]|$)')
const fallback = /(?<!从|去|去往|前往)(?:送|到|在)?((?:[东西南北新老]?(?:校区|宿舍区|宿舍|学生公寓)?[零一二两三四五六七八九十0-9]+(?:号宿舍楼|号楼|栋宿舍楼|栋|舍|号公寓)|图书馆|实验楼|教学楼|体育馆)(?:楼下|大门口|门口|大厅|前台|南门|北门|东门|西门|下)?)(?!取|拿|买|带|打印|帮)/
function parse(raw) {
  let rest = raw.normalize('NFKC').trim()
  let fee = null, deadline = '', place = ''
  // 先取时间，避免把 12:30 后的分钟数当成报价。
  rest = rest.replace(time, (_, t) => {
    deadline = t
    return ' '
  })
  rest = rest.replace(cost.test(rest) ? cost : explicitFee, (_, n) => {
    const f = value(n)
    if (Number.isInteger(f) && f >= 1 && f <= 50) fee = f
    return ''
  })
  const match = rest.match(target) || rest.match(fallback) || rest.match(/到([^,。;、!?\n取拿买带帮]{1,40})(?=[,。;、!?\n]|$)/)
  if (match) {
    place = match[1].trim().replace(/(?:就行|即可|谢谢|可以吗|好吗|吧|啦|哦|哈)+$/,'').trim()
    rest = rest.replace(match[0], '')
  }
  const item = rest.replace(/[,。;、!?\s]+/g,' ').trim()
    .replace(/^(?:麻烦你?|请你?|能不能|能否|能|可以|帮忙|谁能|帮我|给我|我想|想要|需要|找人|豚豚|小蓝|[ :])+/,'')
    .replace(/(?:谢谢|可以吗|好吗|吗|吧|啦|哦|哈|送达| )+$/,'')
    .replace(/^(?:送|带|取|拿|送个|帮忙|给|去|在|请|我|愿意|出|预算)$/,'')
  return {item, place, deadline, fee}
}

function minutes(deadline) {
  const match = deadline.match(new RegExp('(' + number + ')(?:[:点时])(半|一刻|三刻|' + number + ')?'))
  if (!match || /小时/.test(deadline)) return null
  let hour = value(match[1])
  const minute = ({半:30, 一刻:15, 三刻:45})[match[2]] ?? value(match[2] || '0')
  if (/下午|傍晚|今晚|晚上|中午/.test(deadline) && hour < 12) hour += 12
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour > 23 || minute > 59 || hour < 0 || minute < 0) return null
  return hour * 60 + minute
}

// 校园为虚拟 1 公里见方的平面。百分比坐标每格对应 10 米。
const landmarks = [
  ['一食堂',22,24],['二食堂',75,24],['东门驿站',88,43],['文印店',12,43],['图书馆',50,43],
  ['一栋',18,76],['二栋',39,76],['三栋',60,76],['四栋',81,76],
  ['五栋',18,92],['六栋',39,92],['七栋',60,92],['八栋',81,92]
].map(([name,x,y],i)=>({id:'spot'+i,name,x,y}))

function locate(text) {
  const place = text.normalize('NFKC').replace(/\s+/g,'')
    .replace(/(?<!\d)[1-8](?!\d)/g, n=>'一二三四五六七八'[n-1])
    .replace(/第?([一二])(?:号)?(?:餐厅|食堂)/g,'$1食堂')
    .replace(/食堂([一二])号?/g,'$1食堂')
    .replace(/号宿舍楼|号楼|号公寓/g,'栋')
    .replace(/打印店|复印店|打印室|文印中心/g,'文印店')
    .replace(/东门(?:菜鸟|快递)驿站/g,'东门驿站')
  const matches = landmarks.filter(l=>place.includes(l.name) && !new RegExp('[十百一二三四五六七八九0-9]'+l.name).test(place))
  return matches.length === 1 ? matches[0] : null
}
function category(item) {
  if (/还书|归还图书|还一本书|归还借书/.test(item)) return '还书'
  if (/快递|驿站|包裹/.test(item)) return '快递'
  if (/打印|文印|复印|文件|资料/.test(item)) return '打印'
  if (/食堂|餐|饭|面|汤|粥|奶茶|咖啡|美式|蛋|饺|包子|米粉|菜|饮料/.test(item)) return '带饭'
  return '其他'
}
// 道路使用 public/map.js 的 800×600 画布。换回 1 km 见方的百分比坐标后再量距。
// 中央交叉口的白线在 270～274 像素处重叠，合并成同一个节点。
function campusGraph(points) {
  const nodes=[],edges=[],roads=[]
  function node(x,y){
    const id=nodes.length
    nodes.push([x,y])
    edges.push([])
    return id
  }
  const roadNode=(x,y)=>node(x/8,y/6)
  const xs=[59,225,398,565,731],ys=[78,184,274,371,419,503]
  const grid=ys.map(y=>xs.map(x=>roadNode(x,y)))
  function road(a,b){roads.push({a,b,stops:[[0,a],[1,b]]})}
  for(let i=0;i<ys.length;i++){
    if(i!==2 && i!==3){
      road(roadNode(0,ys[i]),grid[i][0])
      road(grid[i][4],roadNode(800,ys[i]))
    }
    for(let j=0;j<xs.length;j++){
      if(i>0)road(grid[i-1][j],grid[i][j])
      if(j===0)continue
      if((i===1||i===3) && (j===2||j===3)){
        const corner=roadNode(j===2?303:505,ys[i])
        road(grid[i][j-1],corner)
        road(corner,grid[i][j])
        road(corner,grid[2][2])
      }else road(grid[i][j-1],grid[i][j])
    }
  }
  for(let j=0;j<xs.length;j++){
    if(j!==2)road(roadNode(xs[j],j===0?38:0),grid[0][j])
    road(grid[5][j],roadNode(xs[j],600))
  }
  function connect(a,b){
    const [x,y]=nodes[a],[u,v]=nodes[b]
    const cost=Math.hypot(x-u,y-v)*10
    edges[a].push([b,cost])
    edges[b].push([a,cost])
  }
  // 每个楼门和同学仅接最近一条步行道，不能借用其他楼门抄近路。
  const access=new Map()
  for(const {id,x,y} of points){
    let best=Infinity,join
    for(const segment of roads){
      const [u,v]=nodes[segment.a],[r,s]=nodes[segment.b]
      const dx=r-u,dy=s-v
      const t=Math.max(0,Math.min(1,((x-u)*dx+(y-v)*dy)/(dx*dx+dy*dy)))
      const px=u+t*dx,py=v+t*dy
      const d=(x-px)**2+(y-py)**2
      if(d<best){best=d;join={segment,t,px,py}}
    }
    const gate=node(x,y),stop=node(join.px,join.py)
    join.segment.stops.push([join.t,stop])
    connect(gate,stop)
    access.set(id,gate)
  }
  for(const {stops} of roads){
    stops.sort((a,b)=>a[0]-b[0])
    for(let i=1;i<stops.length;i++)connect(stops[i-1][1],stops[i][1])
  }
  // 双向道路。每个取货点只跑一次 Dijkstra，复用到所有起点和交接点。
  const cached=new Map()
  return pickup=>{
    if(cached.has(pickup.id))return cached.get(pickup.id)
    const root=access.get(pickup.id)
    const dist=nodes.map(()=>Infinity),prev=[],seen=new Set()
    dist[root]=0
    for(;;){
      let current=-1
      for(let i=0;i<nodes.length;i++){
        if(!seen.has(i) && dist[i]<(current<0?Infinity:dist[current]))current=i
      }
      if(current<0)break
      seen.add(current)
      for(const [next,cost] of edges[current]){
        if(dist[current]+cost>=dist[next])continue
        dist[next]=dist[current]+cost
        prev[next]=current
      }
    }
    const paths=new Map()
    for(const [id,start] of access){
      const path=[]
      for(let at=start;at!==undefined;at=prev[at]){
        const [x,y]=nodes[at],b=path.at(-1),a=path.at(-2)
        if(b && Math.hypot(x-b[0],y-b[1])<1e-8)continue
        if(a && Math.abs((b[0]-a[0])*(y-b[1])-(b[1]-a[1])*(x-b[0]))<1e-8)path.pop()
        path.push([x,y])
      }
      paths.set(id,{path,distance:dist[start]})
    }
    cached.set(pickup.id,paths)
    return paths
  }
}
let graph
function campusWalk(people,person,pickup,dropoff){
  const unknown={distance:null,duration:null,path:null,distanceSource:null}
  if(!pickup||!dropoff)return unknown
  graph??=campusGraph([...people,...landmarks])
  const tree=graph(pickup)
  const leg=p=>p.x===pickup.x && p.y===pickup.y ? tree.get(pickup.id) : tree.get(p.id)
  const start=leg(person),end=leg(dropoff)
  if(!Number.isFinite(start?.distance+end?.distance))return unknown
  // 先消除拆分路段产生的浮点误差，避免恰好半米时前后相差一米。
  const length=Math.round((start.distance+end.distance)*1e6)/1e6
  const path=start.path.concat(end.path.slice(0,-1).reverse())
  return {distance:Math.round(length),duration:Math.round(length/1.25),path,distanceSource:'campus'}
}

module.exports = {parse,minutes,landmarks,locate,category,campusWalk}

// UTC+8 全天使用同一时区，避免 Worker 和本机时区影响同一个约定。
const HOUR=3600000, DAY=24*HOUR
const beijing=ms=>new Date(ms+8*HOUR).toISOString().slice(0,19).replace('T',' ')
const localDay=ms=>Math.floor((ms+8*HOUR)/DAY)*DAY-8*HOUR
function clockAt(source,pm=false){
  const m=source.match(/^(凌晨|早上|早晨|上午|中午|下午|傍晚|今晚|晚上|明早|明晚|夜里|晚|早)?(\d{1,2})(?::(\d{1,2})|[点时](半|1刻|3刻|\d{1,2})?分?)?$/)
  if(!m)return null
  const [,daypart,h,mm,part]=m
  let hour=Number(h)
  const minute=Number(mm??({'半':30,'1刻':15,'3刻':45})[part]??part??0)
  if(hour>23||minute>59)return null
  if((/下午|晚上|傍晚|晚|夜里/.test(daypart)||daypart==='中午'&&hour<=4||!daypart&&pm)&&hour<12)hour+=12
  if(hour===12&&/凌晨|午夜/.test(daypart))hour=0
  return hour*60+minute
}
function timeWindow(text,anchor){
  const unknown=()=>({anchorAt:anchor,timeKind:'unclear',deadlineAt:null,earliestAt:null})
  let rest=String(text||'').normalize('NFKC').replace(/\s/g,'')
    .replace(/[零〇一二两三四五六七八九十]+/g,w=>w.includes('十')?String(value(w)):w.replace(/./g,z=>String(value(z))))
    .replace(/^(希望|请|最迟|最晚|在|截至|截止|约)+/,'').replace(/(之前|以前)$/,'前')
  const duration=rest.match(/^(?:(半|\d+(?:\.\d+)?)(?:个)?(半)?小时(半)?)?(\d+)?(分钟|分|刻钟)?(以内|之内|内|以后|之后|后|前)$/)
  if(duration){
    const [,amount,half,tail,mins,unit,suffix]=duration
    if(!amount&&!mins || (!!mins!==!!unit))return unknown()
    const total=((amount==='半'?0.5:Number(amount||0))+(half||tail?0.5:0))*60+Number(mins||0)*(unit==='刻钟'?15:1)
    if(!Number.isFinite(total)||total<=0||total>60*24*365)return unknown()
    const at=anchor+(suffix==='前'?-1:1)*Math.round(total*60000)
    return suffix.endsWith('后') ? {anchorAt:anchor,timeKind:'after',earliestAt:at,deadlineAt:null}
      : {anchorAt:anchor,timeKind:'within',earliestAt:null,deadlineAt:at}
  }
  let day=localDay(anchor)
  const date=rest.match(/^(?:(\d{4})[-/.年])?(\d{1,2})[-/.月](\d{1,2})[日号]?/)
  const weekday=rest.match(/^(下|本|这)?(?:周|星期|礼拜)([1-7日天])/)
  if(date){
    const y=Number(date[1]||beijing(anchor).slice(0,4)),month=Number(date[2]),d=Number(date[3])
    if(y<1970||y>2100)return unknown()
    const parsed=new Date(Date.UTC(y,month-1,d))
    if(parsed.getUTCMonth()!==month-1||parsed.getUTCDate()!==d)return unknown()
    day=parsed.getTime()-8*HOUR
    rest=rest.slice(date[0].length)
  }else if(weekday){
    const current=new Date(day+8*HOUR).getUTCDay()||7
    const selected=Number(weekday[2])||7
    day+=DAY*(selected-current+(weekday[1]==='下'||!weekday[1]&&selected<current?7:0))
    rest=rest.slice(weekday[0].length)
  }else{
    if(/^大后天/.test(rest))day+=3*DAY
    else if(/^后天/.test(rest))day+=2*DAY
    else if(/^(明|次日)/.test(rest))day+=DAY
    else if(/^昨/.test(rest))day-=DAY
    rest=rest.replace(/^(大后天|后天|明天|昨天|今天|今日|明日|次日)/,'')
  }
  const after=/(后|以后|之后)$/.test(rest)
  if(!/[:点时]/.test(rest))return unknown()
  rest=rest.replace(/(以后|之后|前|后|左右|准时|整|之前|为止)$/,'')
  const parts=rest.split(/(?:到|至|~|—|–|-)/)
  const first=clockAt(parts[0])
  if(first===null||parts.length>2)return unknown()
  const at=day+first*60000
  if(parts.length===2){
    const nextDay=/^(?:次日|翌日|明天)/.test(parts[1])
    const second=clockAt(parts[1].replace(/^(?:次日|翌日|明天)/,''),!nextDay&&/^(下午|傍晚|中午)/.test(parts[0])&&!/^0/.test(parts[1]))
    if(second===null||!nextDay&&second===first)return unknown()
    const end=day+second*60000+(nextDay||second<first?DAY:0)
    return {anchorAt:anchor,timeKind:'range',earliestAt:at,deadlineAt:end}
  }
  return after?{anchorAt:anchor,timeKind:'after',earliestAt:at,deadlineAt:null}
    :{anchorAt:anchor,timeKind:'by',earliestAt:null,deadlineAt:at}
}
Object.assign(module.exports,{timeWindow,beijing,localDay})
