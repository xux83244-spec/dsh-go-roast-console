#!/usr/bin/env node
// scan-runner.mjs —— 开骂台的“扫描选中群”执行端
// 读 roast-scan-request.json 里的 groups，逐个进群、往上滑 3~5 屏，把发言人收进 byGroup。
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

const REQ = path.join(DATA_DIR, 'roast-scan-request.json')
const SCAN = path.join(DATA_DIR, 'roast-scan.json')
const LOG = path.join(DATA_DIR, 'roast-run.log')
const RELAY = '/opt/dsh-app/phone/relay.cjs'
const BRIDGE = '/var/lib/dsh-app/phone/bridge.json'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const say = (t) => {
  const line = `[${new Date().toISOString()}] ${t}`
  console.log(line)
  try {
    fs.appendFileSync(LOG, line + '\n')
  } catch {}
}

class Phone {
  constructor() {
    this.child = null
    this.buf = ''
    this.seq = 0
    this.waiting = new Map()
  }
  async connect() {
    const child = spawn(process.execPath, [RELAY, BRIDGE], { stdio: ['pipe', 'pipe', 'pipe'] })
    this.child = child
    child.stdout.on('data', (d) => this.onData(d))
    child.on('exit', () => (this.child = null))
    await this.rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'scan', version: '1' } })
    this.notify('notifications/initialized', {})
  }
  onData(chunk) {
    this.buf += chunk.toString('utf8')
    let i
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i)
      this.buf = this.buf.slice(i + 1)
      if (!line.trim()) continue
      let m
      try {
        m = JSON.parse(line)
      } catch {
        continue
      }
      if (m.id && this.waiting.has(m.id)) {
        const f = this.waiting.get(m.id)
        this.waiting.delete(m.id)
        f(m)
      }
    }
  }
  notify(m, p) {
    try {
      this.child?.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: m, params: p }) + '\n')
    } catch {}
  }
  rpc(m, p, t = 15000) {
    const id = ++this.seq
    return new Promise((res, rej) => {
      if (!this.child) return rej(new Error('手机没起来'))
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        rej(new Error('手机没回应（' + m + '）'))
      }, t)
      this.waiting.set(id, (msg) => {
        clearTimeout(timer)
        if (msg.error) rej(new Error(msg.error.message || '手机报错'))
        else res(msg.result)
      })
      try {
        this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: m, params: p }) + '\n')
      } catch (e) {
        clearTimeout(timer)
        this.waiting.delete(id)
        rej(e)
      }
    })
  }
  async call(n, a) {
    try {
      const r = await this.rpc('tools/call', { name: n, arguments: a || {} })
      return { ok: !r?.isError, text: (r?.content || []).map((c) => c.text || '').join('\n') }
    } catch (e) {
      return { ok: false, text: String(e?.message || e) }
    }
  }
  close() {
    try {
      this.child?.kill()
    } catch {}
    this.child = null
  }
}

function parse(text) {
  const items = []
  const re = /\[(\d+)\]\s*(?:按钮|输入框|开关|文本|Activity)?\s*([^\n]*)/g
  let m
  while ((m = re.exec(text)) !== null) {
    const label = (m[2] || '').trim()
    if (label) items.push({ id: Number(m[1]), label })
  }
  return { items, screen: (text.match(/屏幕\s+(s\d+|b\d+)/) || [])[1] || '' }
}

const BAN = /^(返回消息|返回|聊天设置|更多|更多功能|表情|相册|语音|拍照|泡泡|发送|发送 · 不可用|图片|input|无文字|mk0|元宝总结|听筒模式|搜索|联系人|动态|消息|我|设置|公告)$|资料卡|LV\d|勋章|正在通话|听筒/

// 只认 QQ/微信 的「X的资料卡」与短昵称按钮，避免把消息正文当成昵称
const JUNK = /^(可上滑|可下滑|无文字|更多|返回|发送|文件|图片|语音|表情|公告|设置|搜索)$|加入了群聊|撤回了一条消息|^\d{1,2}[:：]\d{2}$|^\d{1,2}月|上午|下午|晚上|凌晨|昨天|星期|星期一|星期二|星期三|星期四|星期五|星期六|星期日/

function collectSpeakers(s, into) {
  for (const it of s.items) {
    const raw = it.label.trim()
    const card = raw.match(/^(?:按钮\s*)?(.{1,20})的资料卡$/)
    if (card) {
      const n = card[1].trim()
      if (n && n.length <= 20 && !JUNK.test(n)) into.add(n)
    }
  }
}

const phone = new Phone()
const req = JSON.parse(fs.readFileSync(REQ, 'utf8'))
const groups = req.groups || []
await phone.connect()
say(`开始扫描：${req.appLabel} / ${groups.length} 个群`)

try {
  await phone.call('open', { app: req.app })
  await sleep(2500)
  let s = await phone.call('screen', {})
  if (/选择要使用的应用/.test(s.text)) {
    const el = parse(s.text).items.find((i) => i.label === 'QQ' || i.label === '微信' || i.label === '抖音')
    if (el) {
      await phone.call('tap', { screen: parse(s.text).screen, id: el.id })
      await sleep(2200)
    }
  }
  s = await phone.call('screen', {})
  let p = parse(s.text)
  const tab = p.items.find((i) => i.label.startsWith('消息'))
  if (tab) {
    await phone.call('tap', { screen: p.screen, id: tab.id })
    await sleep(1200)
    s = await phone.call('screen', {})
    p = parse(s.text)
  }

  const result = {}
  for (const g of groups) {
    let list = parse((await phone.call('screen', {})).text)
    let el = list.items.find((i) => i.label.includes(g.slice(0, 6)))
    for (let k = 0; k < 4 && !el; k += 1) {
      await phone.call('scroll', { screen: list.screen, direction: 'down', id: 6 })
      await sleep(700)
      list = parse((await phone.call('screen', {})).text)
      el = list.items.find((i) => i.label.includes(g.slice(0, 6)))
    }
    if (!el) {
      say(`${g}：会话列表里没找到，跳过`)
      continue
    }
    await phone.call('tap', { screen: list.screen, id: el.id })
    await sleep(1800)
    const names = new Set()
    let cur = parse((await phone.call('screen', {})).text)
    collectSpeakers(cur, names)
    for (let k = 0; k < 4; k += 1) {
      const listId = cur.items.find((i) => i.label === undefined) ? 7 : 7
      await phone.call('scroll', { screen: cur.screen, direction: 'up', id: listId })
      await sleep(900)
      cur = parse((await phone.call('screen', {})).text)
      collectSpeakers(cur, names)
    }
    result[g] = [...names].slice(0, 12)
    say(`${g}：扫到 ${result[g].length} 人 → ${result[g].join('、')}`)
    await phone.call('key', { key: 'back' })
    await sleep(1200)
  }

  const scan = JSON.parse(fs.readFileSync(SCAN, 'utf8'))
  scan[req.app] = scan[req.app] || { groups: [], targets: [], byGroup: {} }
  scan[req.app].byGroup = scan[req.app].byGroup || {}
  for (const [g, names] of Object.entries(result)) scan[req.app].byGroup[g] = names
  const all = new Set(scan[req.app].targets || [])
  for (const names of Object.values(result)) for (const n of names) all.add(n)
  scan[req.app].targets = [...all].slice(0, 60)
  fs.writeFileSync(SCAN, JSON.stringify(scan, null, 2))
  const total = Object.values(result).reduce((a, b) => a + b.length, 0)
  say(`写完了：${Object.keys(result).length} 个群 / ${total} 人`)
} catch (e) {
  say('出错：' + (e?.message || String(e)))
} finally {
  phone.close()
  process.exit(0)
}
