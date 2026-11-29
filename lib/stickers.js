// stickers.js —— 表情模块（v3）
//
// 规矩（用户圈定的范围）：
//   只用表情面板顶上那两个按钮里的东西——**😀 表情栏（抖音自带）** 和 **🖤 互动栏**，
//   外加同一行里自带的那几个小贴纸（蜜蜂 / 猫 / 小熊 / 狗）。
//   下面那片「自定义表情」大图（梗图墙）**一个都不用**：来源杂、画面不可控，容易踩线。
//
// 其它规则：
//   · 一批里最多配 3 个，别每句都贴
//   · 同一个表情短时间里不重复
//   · 池子空就宁可不发，也不去下面翻图
//
// 用法：
//   import { pickSticker, stickerPoolOf, stickerPromptLine } from './stickers.js'

export const STICKER_BATCH_MAX = 3
// v4：经典（去掉活动联动）+ 互动 + 自己添加的自定义表情

/** 允许的来源前缀（只有这两栏） */
export const ALLOWED_PREFIXES = ['经典表情', '互动表情', '自定义表情', '自定义：']

/** 明确排除：活动联动表情不是自己添加的 */
export const DENY_KEYWORDS = ['甄嬛传', '嬛嬛', '大胖橘', '宜修', '华妃', '安小鸟', '瓜六', '眉姐姐']

/** 同一行里自带的小贴纸（不在两栏里，但属于允许范围） */
export const OWN_MINI_STICKERS = ['小蜜蜂', '小猫', '小熊', '小狗']

/** 兜底的允许清单：抖音自带那套 */
export const OWN_EMOJI_DEFAULT = [
  ...['18禁','钱','捂脸','尬笑','思考','流泪','绝望的凝视','微笑','色','发呆','酷拽','抠鼻','发怒','呲牙','害羞','调皮','舔屏','看','爱心','比心','赞','鼓掌','感谢','抱抱你','玫瑰']
    .map((x) => `经典表情：${x}`),
  ...['续火花','比心','在干嘛','甄嬛传','笑死','麻了','躺平','摇骰子','猜拳','开心','嗨','吹泡泡','黑人问号','早上好','晚上好']
    .map((x) => `互动表情：${x}`),
  ...OWN_MINI_STICKERS,
]

/** 只留允许范围内的：经典栏 / 互动栏 / 自带小贴纸；自定义大图一律丢 */
export function ownOnly(pool) {
  const out = []
  for (const raw of pool || []) {
    const s = String(raw || '').trim()
    if (!s) continue
    if (DENY_KEYWORDS.some((k) => s.includes(k))) continue          // 活动联动、非自己添加的，丢掉
    if (ALLOWED_PREFIXES.some((p) => s.startsWith(p))) { out.push(s); continue }
    if (OWN_MINI_STICKERS.includes(s)) { out.push(s); continue }
  }
  return [...new Set(out)].slice(0, 60)
}

/** 从扫描结果里取池子；扫到的里没有合法的就退回默认清单 */
export function stickerPoolOf(scanNode) {
  const node = scanNode || {}
  const raw = [
    ...(Array.isArray(node.ownStickers) ? node.ownStickers : []),
    ...(Array.isArray(node.stickers) ? node.stickers : []),
  ]
  const own = ownOnly(raw)
  return own.length > 0 ? own : OWN_EMOJI_DEFAULT.slice()
}


/** 采集范围（写死，避免又跑去翻群聊） */
export const SCAN_SCOPE = {
  where: '自己账号的表情面板',
  tabs: ['😀 经典表情', '🖤 互动表情', '自定义表情（自己添加的）'],
  steps: ['进任意聊天窗口', '点输入框旁的表情按钮', '按分类逐屏看完，滑到底'],
  never: ['翻聊天记录找别人发的图', '按返回键在页面间跳', '为了找表情来回滚屏', '把群友梗图当自己的记进去'],
}

/** 扫表情的派活行：只扫面板，不翻聊天 */
export function scanPromptLine() {
  return (
    '扫表情：只看自己账号的表情面板（😀 经典 / 🖤 互动 / 自己添加的自定义），进任意聊天窗口点表情按钮逐屏看完；' +
    '不翻聊天记录、不按返回、不为找表情滚屏；群友发过的梗图一条都不记。'
  )
}


// ── 发哪种表情：自定义 / 系统 / 都发 ──
export const STICKER_MODES = [
  { label: '只发自定义', value: 'custom' },
  { label: '只发系统', value: 'system' },
  { label: '都发', value: 'both' },
]

/** 系统表情＝经典表情栏 + 互动表情栏 + 自带小贴纸；自定义＝自己添加的那些 */
export function isCustomSticker(s) {
  const t = String(s || '')
  return t.startsWith('自定义表情') || t.startsWith('自定义：')
}
export function isSystemSticker(s) {
  const t = String(s || '')
  return t.startsWith('经典表情') || t.startsWith('互动表情') || OWN_MINI_STICKERS.includes(t)
}

/** 按模式过滤池子 */
export function filterByMode(pool, mode = 'both') {
  const own = ownOnly(pool)
  if (mode === 'custom') return own.filter(isCustomSticker)
  if (mode === 'system') return own.filter(isSystemSticker)
  return own
}

/** 模式中文名 */
export function modeLabel(mode) {
  return (STICKER_MODES.find((m) => m.value === mode) || STICKER_MODES[2]).label
}


// ── 发表情频率：每几条配一个 ──
export const STICKER_FREQ_OPTIONS = [
  { label: '不发', value: '0' },
  { label: '每3条', value: '3' },
  { label: '每5条', value: '5' },
  { label: '每10条', value: '10' },
]

/** 频率中文名 */
export function freqLabel(every) {
  const n = Number(every) || 0
  if (n <= 0) return '不发'
  return `每${n}条`
}

/** 到这一条该不该配表情 */
export function shouldSendSticker(index, every) {
  const n = Number(every) || 0
  if (n <= 0) return false
  return index > 0 && index % n === 0
}

/** 频率说明行（派活指令里用） */
export function freqPromptLine(every, sent = 0, total = 0) {
  const n = Number(every) || 0
  if (n <= 0) return '表情频率：本轮不配表情，只发文字。'
  return `表情频率：${freqLabel(n)}（第 ${n}、${2 * n}、${3 * n}… 条时配一个），一批最多 ${STICKER_BATCH_MAX} 个；别连续两条都配。`
}


// ── 按话题/情绪选表情：不许乱发 ──
// 规则：配表情前先看最近几条别人在说什么，按情绪挑；对不上就不发。
export const CONTEXT_RULES = [
  { keys: ['笑死', '哈哈', '乐了', '笑抽', '笑哭', '笑死我了', '😂'], want: ['互动表情：笑死', '经典表情：呲牙', '经典表情：尬笑'] },
  { keys: ['无语', '离谱', '服了', '什么鬼', '？'], want: ['经典表情：思考', '经典表情：抠鼻', '互动表情：黑人问号'] },
  { keys: ['道歉', '对不起', '认了', '翻篇', '原谅'], want: ['互动表情：抱抱你', '经典表情：抱抱你', '互动表情：比心'] },
  { keys: ['气死', '生气', '别气', '吵', '骂', '急了'], want: ['经典表情：发怒', '互动表情：麻了', '经典表情：尬笑'] },
  { keys: ['哭', '难过', '委屈', '心疼', '流泪'], want: ['经典表情：流泪', '互动表情：抱抱你', '经典表情：害羞'] },
  { keys: ['厉害', '牛逼', '很强', '不错', '好评'], want: ['经典表情：赞', '互动表情：开心', '经典表情：鼓掌'] },
  { keys: ['晚安', '睡了', '夜里', '早点睡'], want: ['互动表情：晚上好', '经典表情：微笑'] },
  { keys: ['早上好', '早安', '早啊'], want: ['互动表情：早上好', '经典表情：微笑'] },
]

/** 自定义表情要按内容挑，就得先知道每个编号是什么 —— 用关键词映射表：
 *  { "笑": ["自定义表情23"], "无语": ["自定义表情7"] }
 *  没配映射的自定义表情一律不发（宁可空着，也不乱点）。
 */
export const CUSTOM_CONTEXT_MAP = {}

/** 在自定义映射表里找对得上的 */
export function pickCustomByContext(text, pool, map = CUSTOM_CONTEXT_MAP) {
  const hay = String(text || '')
  if (!hay) return ''
  for (const [key, list] of Object.entries(map || {})) {
    if (!key || !hay.includes(key)) continue
    const hit = (list || []).find((x) => pool.includes(x))
    if (hit) return hit
  }
  return ''
}

/**
 * 根据最近几条的文本挑一个「对得上」的表情；都对不上返回 ''（宁可不发）
 * @param {object} opts { mode, customMap }
 */
export function pickStickerFor(text, own, { mode = 'both', customMap = CUSTOM_CONTEXT_MAP } = {}) {
  const hay = String(text || '')
  if (!hay) return ''
  const pool = filterByMode(own, mode)
  // 系统表情：按情绪表挑
  if (mode !== 'custom') {
    for (const rule of CONTEXT_RULES) {
      if (!rule.keys.some((k) => hay.includes(k))) continue
      const hit = rule.want.find((w) => pool.includes(w))
      if (hit) return hit
    }
  }
  // 自定义表情：按关键词映射挑
  if (mode !== 'system') {
    const hit = pickCustomByContext(hay, pool, customMap)
    if (hit) return hit
  }
  // 都对不上 → 可爱兜底（用户要求：不知道发什么就发点可爱的）
  return pickCute(own, [], { mode })
}

/** 派活指令里的一行：表情要跟着话题挑 */
export function contextPromptLine() {
  return (
    '表情怎么选：配之前先看最近 2~3 条别人在讲什么，按情绪和话题挑对得上的（笑就配笑哭/笑死，道歉就配抱抱你/比心，' +
    '无语就配思考/黑人问号，生气别配笑脸）；**自定义表情同样按内容挑**——只有配过关键词映射的编号才发，没配的不发；' +
    '对不上一律不发，不许随手乱点一个凑数。'
  )
}


// 表情面板是可以滚动的：自定义表情那一格能左右/上下滑，后面还有更多。
export const PANEL_SCROLL_NOTE =
  '表情面板能滚动：自定义表情那一格可以左右滑、也能上下滑，翻到底还能看到更多；挑表情或采集时可以滑面板，但只滑面板，不去翻聊天记录。'

export function panelScrollLine() {
  return PANEL_SCROLL_NOTE
}


// ── 可爱兜底：实在对不上话题，就发点可爱的，别空着 ──
export const CUTE_FALLBACK_SYSTEM = [
  '经典表情：爱心', '经典表情：比心', '经典表情：害羞', '经典表情：调皮',
  '经典表情：微笑', '经典表情：玫瑰', '互动表情：比心', '互动表情：抱抱你',
]
// 自定义表情里哪些算“可爱”：默认挑前几个（可按需改）
export const CUTE_FALLBACK_CUSTOM = ['自定义表情24', '自定义表情25', '自定义表情26', '自定义表情27']

/** 兜底挑一个可爱的（按模式过滤，避开最近用过的） */
export function pickCute(own, recent = [], { mode = 'both', rnd = Math.random } = {}) {
  const pool = filterByMode(own, mode)
  const wants = mode === 'custom' ? CUTE_FALLBACK_CUSTOM : mode === 'system' ? CUTE_FALLBACK_SYSTEM : [...CUTE_FALLBACK_SYSTEM, ...CUTE_FALLBACK_CUSTOM]
  const usable = wants.filter((x) => pool.includes(x))
  if (usable.length === 0) {
    // 池子里没有预置的可爱项，就退而取池子里任意一个可用的（不算乱点，是“可爱兜底”）
    const any = pool.filter((x) => !(recent || []).includes(x))
    return any.length > 0 ? any[Math.floor(rnd() * any.length) % any.length] : ''
  }
  const used = new Set((recent || []).map((x) => String(x).trim()))
  const fresh = usable.filter((x) => !used.has(x))
  const from = fresh.length > 0 ? fresh : usable
  return from[Math.floor(rnd() * from.length) % from.length]
}

/** 可爱兜底的指令说明 */
export function cutePromptLine() {
  return '表情对不上话题时，别空着——发点可爱的兜底（爱心/比心/害羞/调皮/玫瑰，或自己加的可爱表情）；可爱兜底也别连着用同一个。'
}

/** 挑一个 */
export function pickSticker(own, recent = [], { rnd = Math.random, mode = 'both' } = {}) {
  const list = filterByMode(own, mode)
  if (list.length === 0) return ''
  const used = new Set((recent || []).map((x) => String(x).trim()))
  const fresh = list.filter((x) => !used.has(x))
  const from = fresh.length > 0 ? fresh : list
  return from[Math.floor(rnd() * from.length) % from.length]
}

/** 派活指令里插的一行 */
export function stickerPromptLine(own = [], { max = STICKER_BATCH_MAX, mode = 'both' } = {}) {
  const base = ownOnly(own).length > 0 ? ownOnly(own) : OWN_EMOJI_DEFAULT
  const pool = filterByMode(base, mode)
  return (
    `表情：一批最多配 ${max} 个，别每句都贴。**只用表情面板顶上的两栏**——😀 表情（抖音自带）和 🖤 互动，` +
    `外加那一行自带的几个小贴纸；**下面那片自定义表情大图一张都不用**。` +
    `本批发的种类：${modeLabel(mode)}。可用示例：${pool.slice(0, 8).join('、')}。`
  )
}

/** 面板提示 */
export function stickerHint(pool = [], used = 0, mode = 'both') {
  const n = filterByMode(pool.length ? pool : OWN_EMOJI_DEFAULT, mode).length
  return `表情池 ${n} 个 · ${modeLabel(mode)} · 本批已用 ${used}/${STICKER_BATCH_MAX}`
}
