'use strict'
// 24 位虚构同学扩展档案（严格与第 11 题名单和 ID 一致，零真实学生信息）
// 供第 12 题（隐私边界）、第 15 题（统一默认偏好、四因子排序与模拟同学）只读共享。

const IDS = ['blue', ...Array.from({ length: 23 }, (_, i) => 'agent' + (i + 1))]
const OWNERS = '小满 阿宁 小乔 陈晨 林夕 阿泽 小夏 嘉嘉 墨墨 大白 阿远 小七 安安 南星 小鱼 小林 小叶 晓晓 一一 木木 言言 阿川 糖糖 阿辰'.split(' ')
const PETS = '小蓝 阿栗 小薄荷 桃桃 芋圆 小溪 饼干 豆豆 小禾 南瓜 青团 小莓 星星 泡泡 可可 小竹 海盐 小橙 小葱 蜜桃 薯泥 晴空 焦糖 抹茶'.split(' ')
const BUILDINGS = ['三栋', '五栋', '八栋', '一栋', '二栋', '四栋', '六栋', '七栋']
const FOODS = [
  '面食不加葱，清淡少辣',
  '喜欢微辣，不吃香菜',
  '甜口偏好，少油少盐',
  '喝饮品去冰三分糖',
  '爱吃番茄和菌菇，不吃海鲜',
  '喜欢热汤面，不吃蒜末',
  '清淡饮食，不要花生碎',
  '偏爱咖喱和盖浇饭，微辣'
]
const COURSES = [
  '周二第3节 · 古典诗词',
  '周三第2节 · 校园植物',
  '周四第5节 · 音乐鉴赏',
  '周一第4节 · 数字绘画',
  '周五第2节 · 建筑美学',
  '周三第6节 · 信息设计',
  '周二第7节 · 电影拉片',
  '周四第3节 · 摄影基础'
]

// 覆盖早/午/下午/晚多时段，凌晨 00:00-06:30 无常驻空闲
const SLOT_PRESETS = [
  [{ days: 'daily', start: '07:00', end: '14:30' }, { days: 'daily', start: '17:00', end: '22:30' }],
  [{ days: 'daily', start: '10:30', end: '21:30' }],
  [{ days: 'daily', start: '07:30', end: '13:30' }, { days: 'daily', start: '16:30', end: '22:00' }],
  [{ days: 'daily', start: '08:30', end: '19:30' }],
  [{ days: 'daily', start: '11:00', end: '15:00' }, { days: 'daily', start: '18:00', end: '23:00' }],
  [{ days: 'daily', start: '07:00', end: '12:30' }, { days: 'daily', start: '14:00', end: '21:00' }],
  [{ days: 'weekday', start: '11:30', end: '14:00' }, { days: 'daily', start: '17:30', end: '22:30' }],
  [{ days: 'daily', start: '08:00', end: '22:00' }]
]

const SKILL_PRESETS = [
  ['带饭', '快递', '打印'],
  ['还书', '打印', '快递'],
  ['带饭', '快递', '其他'],
  ['带饭', '还书', '打印'],
  ['快递', '打印', '其他'],
  ['带饭', '快递', '还书', '其他']
]

// 15 单题构建的固定信用分。统一站按第 14 题规则实时计算，分数不同属预期。
const CREDIT_MAP = {
  blue: 93, agent1: 87, agent2: 94, agent3: 98, agent4: 85, agent5: 88,
  agent6: 89, agent7: 91, agent8: 76, agent9: 84, agent10: 90, agent11: 70,
  agent12: 92, agent13: 88, agent14: 86, agent15: 83, agent16: 91, agent17: 85,
  agent18: 89, agent19: 86, agent20: 82, agent21: 90, agent22: 87, agent23: 84
}
const ACCEPT_RATES = [
  0.84, 0.62, 0.88, 0.92, 0.72, 0.76,
  0.80, 0.86, 0.65, 0.74, 0.85, 0.58,
  0.82, 0.78, 0.75, 0.70, 0.83, 0.77,
  0.81, 0.68, 0.73, 0.85, 0.79, 0.71
]
const MIN_FEES = [
  4, 5, 4, 3, 6, 5,
  3, 3, 7, 5, 4, 6,
  3, 4, 5, 4, 3, 5,
  4, 6, 4, 3, 5, 4
]
const MAX_DISTANCES = [
  1600, 1400, 1800, 2200, 1300, 1500,
  1700, 2000, 1200, 1600, 1900, 1100,
  1800, 1600, 1500, 1700, 1900, 1400,
  1600, 1500, 1800, 2100, 1500, 1700
]
const MAX_ORDERS = [
  2, 1, 2, 3, 2, 2,
  2, 2, 1, 2, 2, 1,
  2, 2, 2, 2, 2, 1,
  2, 1, 2, 2, 2, 2
]

const PROFILES_EXT = Object.fromEntries(IDS.map((id, i) => {
  const bldg = BUILDINGS[i % BUILDINGS.length]
  const wing = ['晴川', '星湖', '青枫', '海棠', '晚樱', '云杉'][i % 6]
  const roomNo = String(101 + (i % 6) * 100 + ((i * 7) % 30))
  const code = 'T-' + String(260011 + i * 37).padStart(6, '0')
  return [id, {
    id,
    owner: OWNERS[i],
    pet: PETS[i],
    privacyProfile: {
      nickname: OWNERS[i],
      food: FOODS[i % FOODS.length],
      building: wing + '苑' + bldg,
      shortBuilding: bldg,
      room: '虚拟寝室 ' + roomNo,
      phone: '模拟代号 ' + code,
      schedule: COURSES[i % COURSES.length]
    },
    credit: {
      score: CREDIT_MAP[id] ?? 85,
      isNewbie: id === 'agent11',
      completed: id === 'agent11' ? 2 : 8 + (i % 12)
    },
    acceptRate: ACCEPT_RATES[i],
    matchDefaults: {
      skills: SKILL_PRESETS[i % SKILL_PRESETS.length],
      minFee: MIN_FEES[i],
      maxDistance: MAX_DISTANCES[i],
      maxOrders: MAX_ORDERS[i],
      slots: SLOT_PRESETS[i % SLOT_PRESETS.length]
    }
  }]
}))

function getProfileExt(id) {
  return PROFILES_EXT[id] || null
}

function listProfilesExt() {
  return IDS.map(id => PROFILES_EXT[id])
}

module.exports = { PROFILES_EXT, getProfileExt, listProfilesExt }
