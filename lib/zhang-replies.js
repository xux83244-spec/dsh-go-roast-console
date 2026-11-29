// zhang-replies.js —— 张学良人设的「触发词 → 固定回文」模块（v1）
//
// 规则：只在人设为 zhang（张学良）时生效。
// 群里有人提到蒋介石、汪精卫这一类名字，就直接回下面这段（原样，不要改写、不要删表情）：
//
//   来自中原的一群伙伴😍
//   结庐东南山👽
//   …
//
// 用法：
//   import { matchZhangReply, ZHANG_LYRIC_LINES, ZHANG_TRIGGERS } from './zhang-replies.js'
//   const hit = matchZhangReply(screenText)   // 命中返回整段，没命中返回 ''
//   if (hit) 发 hit

export const PERSONA_KEY = 'zhang'

/** 触发词（命中任意一个就回这段；不区分大小写，允许中间夹符号） */
export const ZHANG_TRIGGERS = [
  '蒋介石',
  '蒋中正',
  '蒋委员长',
  '汪精卫',
  '汪兆铭',
  '汪先生',
  '西安事变',
  '双十二事变',
]

/** 固定回文（逐行；发送时按行发或整段发都行，内容一个字都不要改） */
export const ZHANG_LYRIC_LINES = [
  '来自中原的一群伙伴😍',
  '结庐东南山👽',
  '尘缘难尽莫对寒窗',
  '龙珠合十在胸膛😏',
  '秉承千年卓绝意志🤠',
  '潜修东南山😀',
  '宁静致远风雨声响🙃',
  '不绝如缕持香案😢',
  '香火在雨中烧😡',
  '几十个暑和寒😔',
  '血脉相连一方苦行山😊',
  '龙珠九转十二金光😱',
  '返指五岳和三江😇',
]

/** 整段（用换行连起来，一次性发） */
export function zhangLyricText() {
  return ZHANG_LYRIC_LINES.join('\n')
}

/** 去掉空白/符号后比对，避免「蒋 介 石」「蒋介石。」这种漏判 */
function squash(s) {
  return String(s || '')
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，,。.、！!？?：:；;~～\-—_·"'“”‘’（）()【】\[\]]/g, '')
}

/**
 * 在一段文本（读屏原文或单条消息）里找触发词。
 * @returns {string} 命中返回整段固定回文，否则返回 ''
 */
export function matchZhangReply(text) {
  const hay = squash(text)
  if (!hay) return ''
  for (const t of ZHANG_TRIGGERS) {
    if (hay.includes(squash(t))) return zhangLyricText()
  }
  return ''
}

/** 一条一条返回（想逐行发的时候用） */
export function zhangReplyLines(text) {
  return matchZhangReply(text) ? ZHANG_LYRIC_LINES.slice() : []
}

/** 派活指令里插的那一行 */
export function zhangTriggerPromptLine() {
  return (
    `触发回复（仅张学良人设）：群里有人提到 ${ZHANG_TRIGGERS.slice(0, 4).join('/')} 等名字时，` +
    `不要评论、不要解释，直接把下面这段原样发出去（共 ${ZHANG_LYRIC_LINES.length} 行，表情不要删）：\n` +
    zhangLyricText() +
    `\n冷却（按人算）：同一个人触发后 ${TRIGGER_COOLDOWN_MS / 1000} 秒内再提这些名字，不再贴整段，回一句提示就行；` +
    `换一个人提不受影响，照贴。`
  )
}

/** 面板提示 */
export function zhangTriggerHint() {
  return (
    `张学良触发词：${ZHANG_TRIGGERS.slice(0, 4).join('、')}… → 回 ${ZHANG_LYRIC_LINES.length} 行固定歌词；` +
    `同一人 ${TRIGGER_COOLDOWN_MS / 1000} 秒冷却`
  )
}

// ───────────────────────── 按人冷却 ─────────────────────────
//
// 规则（用户定的）：
//   · 同一个人触发一次，自己进入 20 秒冷却，冷却内再提这几个名字 → 不贴整段，只给一句提示
//   · 冷却按「人」算，别人在这 20 秒里提，不受影响，照贴
//
// 用法：
//   const cd = createTriggerCooldown()
//   const r = cd.check('？？？', 读屏拿到的这句)          // { fire, payload, remainingMs }
//   if (r.fire) 发 r.payload
//   else if (r.reason === 'cooldown') 发 cooldownHint(r.speaker, r.remainingMs)

export const TRIGGER_COOLDOWN_MS = 20_000

/**
 * @param {{ ttlMs?: number, now?: () => number }} [opts] now 可注入，方便测试
 */
export function createTriggerCooldown({ ttlMs = TRIGGER_COOLDOWN_MS, now = () => Date.now() } = {}) {
  const until = new Map() // speaker → 解禁时间戳

  function prune(t) {
    for (const [k, exp] of until) if (exp <= t) until.delete(k)
  }

  return {
    ttlMs,
    /** 只看某个人的剩余冷却（毫秒），0 表示可用 */
    remaining(speaker) {
      const t = now()
      prune(t)
      const exp = until.get(String(speaker ?? '').trim())
      return exp && exp > t ? exp - t : 0
    },
    /**
     * 判定一条消息
     * @returns {{fire: true, payload: string, speaker: string}
     *          | {fire: false, reason: 'no-trigger'}
     *          | {fire: false, reason: 'cooldown', remainingMs: number, speaker: string}}
     */
    check(speaker, text) {
      const key = String(speaker ?? '').trim()
      const payload = matchZhangReply(text)
      if (!payload) return { fire: false, reason: 'no-trigger' }
      const t = now()
      prune(t)
      const exp = until.get(key)
      if (exp && exp > t) return { fire: false, reason: 'cooldown', remainingMs: exp - t, speaker: key }
      until.set(key, t + ttlMs)
      return { fire: true, payload, speaker: key }
    },
    reset() {
      until.clear()
    },
    /** 当前还在冷却里的人（面板显示用） */
    snapshot() {
      const t = now()
      prune(t)
      return [...until.entries()].map(([speaker, exp]) => ({ speaker, remainingMs: exp - t }))
    },
  }
}

/** 冷却内的提示（人设口吻，短句） */
export function cooldownHint(speaker, remainingMs) {
  const s = Math.max(1, Math.ceil(Number(remainingMs || 0) / 1000))
  const who = String(speaker || '').trim() || '老弟'
  return `${who}，你刚点过一回，这景儿二十秒才开一次，还剩 ${s} 秒`
}
