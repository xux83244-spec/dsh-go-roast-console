// own-messages.js —— 「自己发的消息」识别模块（v1）
//
// 为什么需要：连续发消息时，读屏结果里自己的发言和别人发言混在一起，
// 很容易把自己的话当成人家的回话再回一遍（自问自答 / 重复），
// 也容易把「我方账号名下冒出来的陌生内容」当成群里正常聊天忽略掉。
//
// 本模块只做三件事：
//   1) 判定某条气泡是不是自己发的（已发送记录 + 抖音行结构 + 账号昵称）
//   2) 把整屏元素拆成 { own, others } 两堆，统计发言人时只用 others
//   3) 发送前校验输入框内容，出现非预期文字直接判为「账号被他人同时使用」
//
// 抖音群聊的行结构（实测）：
//   别人： 按钮 <X的头像>  →  按钮 <X>  →  [管理员]  →  气泡文字
//   自己： 按钮 <X>        →  气泡文字  →  [已读]  →  按钮 <X的头像>
// 所以「名字按钮在前、同名头像按钮在后夹住一段文字」= 自己的消息。

import fs from 'node:fs'
import path from 'node:path'

export const ADMIN_WORDS = new Set(['管理员', '群主'])

/** 去掉空白与全角空格，用于已发送记录比对 */
export function norm(s) {
  return String(s == null ? '' : s)
    .replace(/\u200b|\u2060|\ufeff/g, '')
    .replace(/[\s\u3000]+/g, ' ')
    .trim()
}

/** 把 mcp__phone__screen 的文本切成结构化条目 */
export function parseScreen(text) {
  const out = []
  const lines = String(text || '').split('\n')
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    // 一行里可能塞了多个元素：[25] 按钮 甲的头像   [26] 按钮 甲
    for (const seg of line.split(/(?=\[\d+\])/)) {
      const t = seg.trim()
      if (!t) continue
      const m = t.match(/^\+?\[(\d+)\]\s*([\s\S]*)$/)
      if (!m) continue
      const id = Number(m[1])
      let body = (m[2] || '').replace(/\s*·\s*空.*$/, '').trim()
      const isButton = /^按钮\s*/.test(body)
      body = body.replace(/^按钮\s*/, '').trim()
      if (!body) continue
      const avatar = /的头像$/.test(body)
      out.push({
        id,
        body,
        name: avatar ? body.replace(/的头像$/, '') : body,
        kind: avatar ? 'avatar' : /^文本\s*/.test(m[2] || '') ? 'meta' : isButton ? 'button' : 'text',
      })
    }
  }
  return out
}

const META = /^(已读|\d+人已读|管理员|群主|回复|公告|置顶|收藏|设置|文本)$/

/**
 * 把一屏条目拆成自己的和别人发的。
 * @param {string} screenText 读屏原文
 * @param {{nick?: string, sent?: Iterable<string>}} opts
 * @returns {{own: string[], others: {name: string, text: string}[], suspicious: string[]}}
 */
export function splitByOwnership(screenText, opts = {}) {
  const items = parseScreen(screenText)
  const ownNick = norm(opts.nick || '')
  const sentSet = new Set([...(opts.sent || [])].map(norm))
  const own = []
  const others = []
  const suspicious = []

  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    if (it.kind !== 'text') continue
    const text = norm(it.body)
    if (!text || ADMIN_WORDS.has(text) || META.test(text)) continue

    // 往前往后各找一个「按钮」，看是否形成 名字 → 文字 → 同名头像 的夹心结构
    let before = null
    for (let j = i - 1; j >= 0 && j >= i - 4; j--) {
      if (items[j].kind === 'button') {
        before = items[j]
        break
      }
      if (items[j].kind === 'text' && norm(items[j].body).length > 24) break
    }
    let after = null
    for (let k = i + 1; k < items.length && k <= i + 4; k++) {
      if (items[k].kind === 'avatar' || (items[k].kind === 'button' && /的头像$/.test(items[k].body))) {
        after = items[k]
        break
      }
      if (items[k].kind === 'text' && norm(items[k].body).length > 24) break
    }

    const sandwich =
      before &&
      after &&
      !/的头像$/.test(before.body) &&
      norm(after.name) === norm(before.body)

    const byLog = sentSet.has(text)
    // 只有「名字按钮就在这段文字前面」才算按昵称判定，避免把别人的话算到自己头上
    const byNick = ownNick && before && !/的头像$/.test(before.body) && norm(before.body) === ownNick

    if (sandwich || byLog || byNick) {
      own.push(text)
      // 结构上像我方发出，但既不在本次已发送记录里、也不是我们认识的昵称
      if (!byLog && !byNick) suspicious.push(text)
    } else {
      others.push({ name: norm(before?.body || after?.name || ''), text })
    }
  }
  return { own, others, suspicious }
}

/** 只取别人的发言人昵称（去重，保持出现顺序） */
export function otherSpeakers(screenText, opts = {}) {
  const { others } = splitByOwnership(screenText, opts)
  const me = norm(opts.nick || '')
  const seen = new Set()
  const list = []
  for (const o of others) {
    const n = o.name
    if (me && n === me) continue
    if (!n || n.length > 24) continue
    if (ADMIN_WORDS.has(n)) continue
    if (seen.has(n)) continue
    seen.add(n)
    list.push(n)
  }
  return list
}

/**
 * 已发送记录 + 输入框校验的守卫。
 * 记录落盘到 <jobDir>/roast-sent.json，形如
 *   { "com.ss.android.ugc.aweme": { "group": "锁宗（湖妹的粉丝群）", "sent": ["…"] } }
 */
export function createOwnGuard({ jobDir, app, group, nick } = {}) {
  const file = jobDir ? path.join(jobDir, 'roast-sent.json') : null
  let sent = []
  let stale = []

  function read() {
    if (!file) return {}
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch {
      return {}
    }
  }
  function flush() {
    if (!file) return
    try {
      const all = read()
      all[app || 'default'] = { group: group || '', nick: nick || '', sent, at: new Date().toISOString() }
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, JSON.stringify(all, null, 2))
    } catch {
      /* 记录失败不影响发送 */
    }
  }

  const node = read()[app || 'default']
  if (node && Array.isArray(node.sent)) sent = node.sent.slice(-400)
  if (node && Array.isArray(node.stale)) stale = node.stale.slice(-50)
  if (!nick && node && node.nick) nick = node.nick

  return {
    get nick() {
      return nick
    },
    get sent() {
      return sent.slice()
    },
    get stale() {
      return stale.slice()
    },
    /** 记一条「我发的」 */
    markSent(text) {
      const t = norm(text)
      if (!t) return
      sent.push(t)
      if (sent.length > 400) sent = sent.slice(-400)
      flush()
    },
    /** 这条是不是我发的 */
    isOwn(text) {
      return sent.includes(norm(text))
    },
    /** 我方名下出现过、但我没写过的内容 */
    markStale(text) {
      const t = norm(text)
      if (!t || stale.includes(t)) return
      stale.push(t)
      if (stale.length > 50) stale = stale.slice(-50)
      flush()
    },
    /**
     * 发送前校验：输入框里必须正好是我刚输入的那句。
     * @returns {{ok: boolean, reason?: string, foreign?: string}}
     */
    checkInput(inputValue, expected) {
      const got = norm(inputValue)
      const want = norm(expected)
      if (!got) return { ok: false, reason: '输入框是空的，没有输入进去' }
      if (got !== want) return { ok: false, reason: '输入框内容与预期不一致', foreign: got }
      return { ok: true }
    },
    /** 读一屏，返回哪些是我发的、哪些是别人、哪些可疑 */
    inspect(screenText) {
      const r = splitByOwnership(screenText, { nick, sent })
      for (const s of r.suspicious) {
        if (!sent.includes(norm(s))) this.markStale(s)
      }
      return r
    },
  }
}
