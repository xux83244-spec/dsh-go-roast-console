// read-receipts.js —— 「看谁已读」模块（v1）
//
// 群里每条消息底下会显示「N人已读」。助手读屏时把它抄下来，记进一本流水账，
// 面板上就能看到自己哪句话被多少人看了、哪些没动静。
//
// 规则：
//   · 只记自己账号发的消息（别人发的不记）
//   · 同一句只留最新一次的已读数
//   · 最多留 60 条，老的自动丢
//
// 用法：
//   import { parseReadCount, recordRead, summarize, readHint } from './read-receipts.js'
//   const n = parseReadCount('8人已读')        // → 8
//   log = recordRead(log, { text, read: n, at })

export const READ_LOG_MAX = 60

/** 从读屏文字里取已读数：「8人已读」→ 8；「已读」→ 1；没有 → 0 */
export function parseReadCount(text) {
  const s = String(text || '')
  const m = s.match(/(\d+)\s*人\s*已读/)
  if (m) return Math.max(0, Number(m[1]))
  if (/已读/.test(s)) return 1
  return 0
}

/** 记一条；同 text 覆盖，按时间新→旧排 */
export function recordRead(log, entry) {
  const list = Array.isArray(log) ? log.slice() : []
  const text = String((entry && entry.text) || '').trim()
  if (!text) return list
  const read = Math.max(0, Number((entry && entry.read) || 0))
  const at = (entry && entry.at) || new Date().toISOString()
  const rest = list.filter((x) => String(x && x.text).trim() !== text)
  rest.unshift({ text: text.slice(0, 200), read, at })
  return rest.slice(0, READ_LOG_MAX)
}

/** 汇总：条数、总已读、被读最多的三条、零已读的几条 */
export function summarize(log) {
  const list = Array.isArray(log) ? log.filter((x) => x && x.text) : []
  const total = list.reduce((a, x) => a + (Number(x.read) || 0), 0)
  const ranked = list.slice().sort((a, b) => (Number(b.read) || 0) - (Number(a.read) || 0))
  return {
    count: list.length,
    total,
    top: ranked.slice(0, 3),
    zero: list.filter((x) => !Number(x.read)).length,
  }
}

/** 面板/指令里的一行短提示 */
export function readHint(log) {
  const s = summarize(log)
  if (s.count === 0) return '已读：还没记过（发完每条顺手抄一下「N人已读」）'
  const top = s.top[0]
  return `已读：记了 ${s.count} 条 · 合计 ${s.total} 人 · 最高「${String(top.text).slice(0, 10)}」${top.read} 人`
}

/** 派活指令里插的一行：要求助手顺手记已读 */
export function readPromptLine() {
  return (
    '已读：每发完一条，顺手看一眼这条底下的「N人已读」，把数字记进已读流水（面板「已读」那一页），' +
    '这样能看出哪句有人看、哪句没人理；别人的消息不记。'
  )
}
