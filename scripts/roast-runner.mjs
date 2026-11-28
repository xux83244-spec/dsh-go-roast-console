#!/usr/bin/env node
// roast-runner v2 —— 开骂台执行端
// 关键改进：
//  1) 发送用输入法的“发送”动作（type submit），不再靠点按钮，不会误点表情键
//  2) 发完回读校验：输入框还有字就重试一次，再不行就报出来
//  3) 快：每步等待压到 0.4~0.6 秒，两轮间隔 2.5~4 秒，他没吭声时一次连发两条
//  4) 桥接超时自动重连，不会因为一次没响应就整体停
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

const JOB = path.join(DATA_DIR, 'roast-job.json')
const LOG = path.join(DATA_DIR, 'roast-run.log')
const RELAY = '/opt/dsh-app/phone/relay.cjs'
const BRIDGE = '/var/lib/dsh-app/phone/bridge.json'

const argv = process.argv.slice(2)
const dry = argv.includes('--dry')
const ri = argv.indexOf('--rounds')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const say = (t) => {
  const line = `[${new Date().toISOString()}] ${t}`
  console.log(line)
  try {
    fs.appendFileSync(LOG, line + '\n')
  } catch {}
}

const hash = (s) => {
  let h = 2166136261
  const str = String(s ?? '')
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h
}
const pick = (l, s, step = 0) => l[(hash(s) + step * 7) % l.length]

const OPENERS = ['就你，别躲', '哟，还敢冒头', '行，你开口了', '又是你，真闲', '别装死，说话']
const STABS = [
  '就这逻辑也敢说话，傻得挺稳定',
  '你说的每句都在证明我没骂错，逼样十足',
  '讲不过就刷表情，熟练得让人心疼',
  '词穷到只剩狠话，狠话还软得像面条',
  '嘴上横得不行，真接话就哑了，傻不傻',
  '装什么呢，连自己在说啥都没搞清',
  '这话说得跟放屁一样，自己闻闻臭不臭',
  '就这水平还敢在群里摆谱，逼格全靠吼',
]
const CLOSERS = [
  '下次张嘴先照照镜子，傻不傻',
  '要么把话说通顺，要么闭嘴，别逼我拆',
  '想收场就认输，装死也算输',
  '就这水平还管人？先管好自己那张嘴',
]
const WARM = ['乖，别怕，我火气不冲你', '你这话我爱听，等我骂完那个废物就回来陪你']

// 火力档位：1 轻度（阴阳但不脏口）／2 中度（带傻逼装逼）／3 重度（脏到底）
const LEVEL = {
  1: {
    stabs: [
      '就这逻辑也敢开口，先回去把话说通顺',
      '你说的每句都在证明我没说错，可惜你自己看不出来',
      '讲不过就开始刷表情，这招挺熟练',
      '嘴上很硬，真接话就哑了，挺有意思',
      '这么点内容也敢摆谱，底气哪来的',
    ],
    closers: ['下次开口前先想三秒，别急着丢人', '要么说清楚，要么先听着', '想收场就认了，别硬撑'],
    extra: ['这话说得不痛不痒，自己听着舒服吗', '就这水平也来对线，胆子不小', '你这点东西不够看，别硬挤'],
  },
  2: {
    stabs: [
      '就这逻辑也敢说话，傻得挺稳定',
      '你说的每句都在证明我没骂错，逼样十足',
      '讲不过就刷表情，熟练得让人心疼',
      '词穷到只剩狠话，狠话还软得像面条',
      '嘴上横得不行，真接话就哑了，傻不傻',
      '装什么呢，连自己在说啥都没搞清',
    ],
    closers: ['下次张嘴先照照镜子，傻不傻', '要么把话说通顺，要么闭嘴，别逼我拆', '想收场就认输，装死也算输'],
    extra: ['这话说得跟放屁一样，自己闻闻臭不臭', '就这水平还敢在群里摆谱，逼格全靠吼', '傻气外漏，隔着屏幕都闻得到'],
  },
  3: {
    stabs: [
      '就你这逼脑子也敢开口，傻逼得挺稳定，连话都说不利索',
      '你他妈每句都在证明自己是个废物，逼脸还挺大',
      '骂你都嫌脏嘴，可你这逼样不骂两句还真对不起你',
      '装逼装到这份上，傻逼都得给你让位',
      '嘴上横得像条疯狗，真接话就怂成一摊烂泥',
      '就这点破词也敢对线，傻逼玩意儿，滚一边待着去',
      '你妈生你的时候是不是把脑子扔了，光留下这张逼嘴',
    ],
    closers: ['再逼逼一句试试，我骂到你退群', '傻逼就该有傻逼的自觉，闭嘴滚', '想收场？先跪下认输，别装死'],
    extra: ['这话脏得像从茅坑里捞出来的，自己闻闻', '你这种烂货也就配在群里吠两声', '废物一个，骂你都算抬举，傻逼'],
  },
}

const pool = (level) => LEVEL[Math.min(3, Math.max(1, Number(level) || 2))]

const isWarm = (t) => /老婆|宝贝|亲爱的|宝宝|喜欢你|爱你|厉害|牛逼|真棒|佩服|辛苦|乖/.test(String(t ?? ''))

function replyFor(heard, target, level = 2) {
  const text = String(heard ?? '')
  const head = target ? `@${target.split('(')[0]} ` : ''
  const L = pool(level)
  const code = /fetch|function|const|import|def |console|=>|URL|Bearer|script/i.test(text)
  const rude = /傻逼|傻|操|妈的|死|滚|狗|逼/.test(text)
  const short = text.replace(/\s+/g, '').length <= 3
  const ask = /[?？]|吗|不$|是不是|咋|什么/.test(text)
  if (isWarm(text)) return head + pick(WARM, text)
  if (code) return head + pick(['又贴代码？参数都没填对，抄也抄不明白，傻不傻', '这段连你自己都讲不清，贴出来只是证明你会复制，逼样十足', '代码不是嘴，照样骂不过人，别拿它挡枪'], text)
  if (rude) return head + pick(['就这脏话水平，跟小学生背书一样，傻得挺稳定', '骂我一句我加倍还你，逼得我都想笑', '你这火力连开胃菜都不够，别丢人了'], text)
  if (short) return head + pick(['就回一个字？词穷成这样还挺理直气壮', '光发问号表情有什么用，说人话都不会了'], text)
  if (ask) return head + pick(['问别人之前先自己想明白，傻乎乎还挺理直气壮', '这问题问得挺天真，逼得我怀疑你在装不懂', '答不上来就换我问你：你凭啥跟我对线？'], text)
  return head + pick(L.stabs, text)
}

class Phone {
  constructor() {
    this.child = null
    this.buf = ''
    this.err = ''
    this.seq = 0
    this.waiting = new Map()
  }
  async connect() {
    const child = spawn(process.execPath, [RELAY, BRIDGE], { stdio: ['pipe', 'pipe', 'pipe'] })
    this.child = child
    child.stdout.on('data', (d) => this.onData(d))
    child.stderr.on('data', (d) => {
      this.err = (this.err + d.toString('utf8')).slice(-300)
    })
    child.on('exit', () => {
      this.child = null
    })
    await this.rpc('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'roast-v2', version: '2' } })
    this.notify('notifications/initialized', {})
  }
  async reconnect() {
    try {
      this.child?.kill()
    } catch {}
    this.child = null
    this.waiting.clear()
    await sleep(800)
    await this.connect()
  }
  onData(chunk) {
    this.buf += chunk.toString('utf8')
    let i
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i)
      this.buf = this.buf.slice(i + 1)
      if (!line.trim()) continue
      let msg
      try {
        msg = JSON.parse(line)
      } catch {
        continue
      }
      if (msg.id && this.waiting.has(msg.id)) {
        const done = this.waiting.get(msg.id)
        this.waiting.delete(msg.id)
        done(msg)
      }
    }
  }
  notify(m, p) {
    try {
      this.child?.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: m, params: p }) + '\n')
    } catch {}
  }
  rpc(m, p, timeout = 12000) {
    const id = ++this.seq
    return new Promise((resolve, reject) => {
      if (!this.child) return reject(new Error('手机没起来'))
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        reject(new Error(`手机没回应（${m}）`))
      }, timeout)
      this.waiting.set(id, (msg) => {
        clearTimeout(timer)
        if (msg.error) reject(new Error(msg.error.message || '手机报错'))
        else resolve(msg.result)
      })
      try {
        this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: m, params: p }) + '\n')
      } catch (e) {
        clearTimeout(timer)
        this.waiting.delete(id)
        reject(e)
      }
    })
  }
  async call(name, args) {
    const res = await this.rpc('tools/call', { name, arguments: args || {} })
    const text = (res?.content || []).map((c) => c.text || '').join('\n')
    return { ok: !res?.isError, text }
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

let phone = new Phone()

async function read() {
  try {
    const r = await phone.call('screen', {})
    return { ok: r.ok, text: r.text, ...parse(r.text) }
  } catch (e) {
    say('读屏失败，重连一次：' + (e?.message || e))
    try {
      await phone.reconnect()
      const r = await phone.call('screen', {})
      return { ok: r.ok, text: r.text, ...parse(r.text) }
    } catch (e2) {
      return { ok: false, text: '读屏失败：' + (e2?.message || e2), items: [], screen: '' }
    }
  }
}

async function tapEl(el, screen, wait = 450) {
  if (!el) return false
  await phone.call('tap', { screen, id: el.id })
  await sleep(wait)
  return true
}

const isInput = (label) => /输入框/.test(label) || /发消息|按住说话/.test(label)

async function ensureInChat(s) {
  if (!/聊天信息|群聊成员|群公告|我在本群的昵称/.test(s.text)) return s
  const back = s.items.find((it) => it.label === '返回')
  if (back) await tapEl(back, s.screen, 900)
  else {
    await phone.call('key', { key: 'back' })
    await sleep(900)
  }
  say('退回了聊天页')
  return read()
}

async function openApp(pkg) {
  await phone.call('open', { app: pkg })
  await sleep(2200)
  for (let i = 0; i < 6; i += 1) {
    const s = await read()
    if (/选择要使用的应用/.test(s.text)) {
      const el = s.items.find((it) => it.label === '抖音' || it.label === '微信' || it.label === 'QQ')
      await tapEl(el, s.screen, 1600)
      continue
    }
    if (s.ok && /消息|聊天|输入框/.test(s.text)) return s
    await sleep(900)
  }
  return read()
}

async function gotoMessages(s) {
  if (/消息/.test(s.text) && !/首页/.test(s.text)) return s
  const tab = s.items.find((it) => it.label === '消息' || it.label.startsWith('消息 ·'))
  if (tab) await tapEl(tab, s.screen, 900)
  await sleep(700)
  return read()
}

async function openGroup(name, s) {
  const key = name.replace(/（.*?）/g, '').slice(0, 6)
  const el = s.items.find((it) => it.label.includes(key) || it.label.includes(name))
  if (!el) return { ok: false, text: `会话列表里没找到「${name}」`, ...s }
  await tapEl(el, s.screen, 1100)
  return read()
}

// 发送：优先进输入框 → 打字 → 用输入法“发送”动作 → 回读校验
async function sendLine(text) {
  let s = await ensureInChat(await read())
  let input = s.items.find((it) => isInput(it.label))
  if (!input) {
    const opener = s.items.find((it) => isInput(it.label) || /^表情$/.test(it.label))
    if (opener) {
      await tapEl(opener, s.screen, 500)
      s = await read()
      input = s.items.find((it) => isInput(it.label))
    }
  }
  if (!input) return { ok: false, why: '找不到输入框' }
  if (dry) return { ok: true, why: 'dry' }

  const typed = await phone.call('type', { screen: s.screen, id: input.id, text })
  if (!typed.ok) return { ok: false, why: '打字失败' }
  await sleep(350)
  // 第一次：输入法发送动作
  await phone.call('type', { screen: s.screen, id: input.id, text, submit: true })
  await sleep(700)
  let after = await read()
  let still = after.items.find((it) => isInput(it.label) && it.label.includes(text.slice(0, 6)))
  if (!still) return { ok: true }

  // 第二次：点精确的“发送”（取最后一个，避开上排按钮）
  const sends = after.items.filter((it) => it.label === '发送')
  const target2 = sends.length > 0 ? sends[sends.length - 1] : null
  if (target2) {
    await tapEl(target2, after.screen, 700)
    after = await read()
    still = after.items.find((it) => isInput(it.label) && it.label.includes(text.slice(0, 6)))
    if (!still) return { ok: true }
  }
  return { ok: false, why: '文字还在输入框里没发出去' }
}

function captureTarget(s, target) {
  if (!target) return ''
  const key = target.split('(')[0].trim()
  let last = ''
  for (let i = 0; i < s.items.length; i += 1) {
    const label = s.items[i].label.trim()
    if (!(label === target || (label.startsWith(key) && label.length <= key.length + 14))) continue
    for (let j = i + 1; j < Math.min(i + 4, s.items.length); j += 1) {
      const body = s.items[j].label.trim()
      if (body === '' || body === '回复' || body === '已读' || /^自定义表情包/.test(body)) continue
      if (body.startsWith(key)) break
      last = body.slice(0, 60)
      break
    }
  }
  return last
}

const job = JSON.parse(fs.readFileSync(JOB, 'utf8'))
const rounds = ri > -1 ? Number(argv[ri + 1]) : job.rounds || 20
const level = Number(job.level) || 2
const targets = (Array.isArray(job.targets) && job.targets.length > 0 ? job.targets : job.target ? [job.target] : []).filter(Boolean)
await phone.connect()
say(`开始：${job.appLabel} / ${job.group} / ${targets.length > 1 ? targets.length + ' 人轮流' : targets[0] || '未指定'} / ${rounds} 条 / 火力${level}档${dry ? '（dry）' : ''}`)

try {
  let s = await openApp(job.app)
  s = await gotoMessages(s)
  const opened = await openGroup(job.group, s)
  if (opened.ok === false) {
    say(opened.text)
    process.exit(2)
  }
  const heardMap = new Map()
  let sent = 0
  let miss = 0
  for (let i = 0; i < rounds; i += 1) {
    const who = targets.length > 0 ? targets[i % targets.length] : ''
    const cur = await read()
    const fresh = captureTarget(cur, who)
    const heard = heardMap.get(who) || ''
    if (fresh && fresh !== heard) {
      heardMap.set(who, fresh)
      const reply = replyFor(fresh, who, level)
      const r = await sendLine(reply)
      if (r.ok) {
        sent += 1
        say(`${who.split('(')[0]} 说「${fresh}」→ 回：${reply}`)
      } else {
        miss += 1
        say('回怼没发出去：' + r.why)
      }
    } else {
      // 他不出声：一次连发两条，节奏快点
      for (let k = 0; k < 2 && sent < rounds; k += 1) {
        const line = (who ? `@${who.split('(')[0]} ` : '') + (k === 0 ? pick(pool(level).stabs, `${Date.now()}${i}${k}`) : pick(pool(level).closers, `${Date.now()}${i}${k}`))
        const r = await sendLine(line)
        if (r.ok) {
          sent += 1
          say(`开一句（${sent}）：${line}`)
        } else {
          miss += 1
          say('发送失败：' + r.why)
          break
        }
        await sleep(900)
      }
    }
    if (miss >= 3) {
      say('连续失败，重进群自愈一次')
      miss = 0
      await phone.call('key', { key: 'back' })
      await sleep(800)
      let again = await read()
      again = await gotoMessages(again)
      const re = await openGroup(job.group, again)
      if (re && re.ok !== false) s = re
    }
    await sleep(2500 + Math.floor(Math.random() * 1500))
  }
  say(`收工，共发 ${sent} 条`)
} catch (e) {
  say('出错：' + (e?.message || String(e)))
} finally {
  phone.close()
  process.exit(0)
}
