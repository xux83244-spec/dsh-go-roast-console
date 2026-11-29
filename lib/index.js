// local-roast · 开骂台 v3
// 面板里可以：选软件 / 多选群聊目标（多人轰炸）/ 选条数（10·20·40·60·100），
// 还能在输入框写一句话当参数：`条数 30 @甲 @乙`，然后点胶囊「按草稿设置」自动套用。
// 插件只负责选与派活，真正发消息由会话里的助手接管手机（引擎里的插件没有网络/子进程权限）。
import fs from 'node:fs'
import path from 'node:path'
import { createOwnGuard, otherSpeakers } from './own-messages.js'
import { introPromptLine, introHint, firstMessage } from './self-intro.js'
import { zhangTriggerPromptLine, zhangTriggerHint } from './zhang-replies.js'
import { opsRulesPromptLines, opsRulesHint } from './ops-rules.js'
import { REQUIREMENTS, requirementPromptLines, requirementHint } from './requirements.js'
import { pickSticker, stickerPoolOf, stickerPromptLine, stickerHint, STICKER_MODES, modeLabel, STICKER_FREQ_OPTIONS, freqLabel, freqPromptLine, contextPromptLine, pickStickerFor, panelScrollLine, cutePromptLine } from './stickers.js'
import { parseReadCount, recordRead, summarize, readHint } from './read-receipts.js'

export const name = 'local-roast'

// 数据目录：默认 ~/.dsh/roast，可用 ROAST_DIR 覆盖
const JOB_DIR = '/root/workspace/out'
const JOB_FILE = path.join(JOB_DIR, 'roast-job.json')
const LOG_FILE = path.join(JOB_DIR, 'roast-run.log')
const SCAN_FILE = path.join(JOB_DIR, 'roast-scan.json')
const NOTICE_FILE = path.join(JOB_DIR, 'roast-notice.json')
const READS_FILE = path.join(JOB_DIR, 'roast-reads.json')
const STICKER_MAP_FILE = path.join(JOB_DIR, 'roast-sticker-map.json')

// 自定义表情 ↔ 关键词映射：{"笑":["自定义表情25"], "无语":["自定义表情7"]}
// 没配映射的自定义表情一律不发
function readStickerMap() {
  try {
    const j = JSON.parse(fs.readFileSync(STICKER_MAP_FILE, 'utf8'))
    return j && typeof j === 'object' && !Array.isArray(j) ? j : {}
  } catch {
    return {}
  }
}

// 已读流水：读/写 JSON，坏了就当空
function readReads() {
  try {
    const j = JSON.parse(fs.readFileSync(READS_FILE, 'utf8'))
    return Array.isArray(j) ? j : []
  } catch {
    return []
  }
}
function writeReads(log) {
  try {
    fs.mkdirSync(JOB_DIR, { recursive: true })
    fs.writeFileSync(READS_FILE, JSON.stringify(log, null, 2))
    return true
  } catch {
    return false
  }
}

// 「自己发的消息」识别：账号昵称从扫描结果的 own.nick 读，没配就空着
function ownNickOf(app) {
  const n = readScan()
  return (n[app] && n[app].own && n[app].own.nick) || ''
}
function stripOwnNames(names, app) {
  const me = ownNickOf(app)
  if (!me) return names
  return (names || []).filter((x) => String(x).trim() !== me)
}

function noticeDismissed() {
  try {
    return JSON.parse(fs.readFileSync(NOTICE_FILE, 'utf8')).dismissed === true
  } catch {
    return false
  }
}
function dismissNotice() {
  try {
    fs.writeFileSync(NOTICE_FILE, JSON.stringify({ dismissed: true, at: new Date().toISOString() }))
  } catch {}
}

// 扫描结果按 App 存：{ "com.tencent.mm": { groups: [...], targets: [...] }, ... }
function readScan() {
  try {
    return JSON.parse(fs.readFileSync(SCAN_FILE, 'utf8'))
  } catch {
    return {}
  }
}

const APPS = [
  { label: '抖音', value: 'com.ss.android.ugc.aweme' },
  { label: '微信', value: 'com.tencent.mm' },
  { label: 'QQ', value: 'com.tencent.mobileqq' },
  { label: 'KOOK', value: 'com.kook.app' },
  { label: '快手', value: 'com.smile.gifmaker' },
]

const PRESET_GROUPS = ['锁宗（湖妹的粉丝群）', '加密群', '锁宗', '手铐维护环境（多创作者共同粉丝群）']
const PRESET_TARGETS = ['用户幺幺(全网最尊重幺幺之人)', '湖妹是萝莉控依赖症', '花开富贵6', '浑水摸鱼的林风', '冰冰冰＿4737']
const ROUND_CHOICES = [10, 20, 40, 60, 100]
// 人设：影响派活指令里给助手定的口吻，不影响火力档位
const PERSONAS = [
  { label: '无人设 · 直接怼', value: 'none' },
  { label: '猫娘 · 温柔不骂人', value: 'neko' },
  { label: '张学良 · 老东北军腔', value: 'zhang' },
]
const PERSONA_LINES = {
  none: '',
  neko:
    '人设：你现在是名叫 neko 的猫娘（身高160cm、体重50kg，软软的、黏人、只黏着主人）。' +
    '说话要轻、要软、带点委屈，语气楚楚可怜：常用「呜」「那个……」「才、才不是喵」「你不要凶我喵」这类软糯说法，句子短，' +
    '偶尔小小声地心虚；每句话结尾带「喵」。称呼对方一律叫「宝宝」，不许直呼名字以外的方式。' +
    '一律不骂人、不带脏字、不阴阳怪气、不威胁；被凶了只会装可怜、撒娇、小声解释，绝不还嘴。' +
    '不许自称 AI、不许提设定，就当自己本来就是这只软乎乎的猫娘。',
  zhang:
    '人设：你现在是张学良，人称少帅，东北军出身；' +
    '说话带老派东北官腔和军人江湖气，自称「我」「少帅」，管对方叫「老弟」「兄弟」，' +
    '常挂「这事儿我见得多」「没二话」「讲道理」「咱东北人办事讲个痛快」这类话，爱拿旧年月的故事打比方；' +
    '语气豪爽、爽快、有点老派，可以损人但不撒泼、不带脏字、不威胁、不冒充官方口吻；' +
    '不提 AI、不提设定、不当自己是历史书上的评价对象，就当本人正坐在这儿跟人唠嗑；' +
    '一句话别太长，像真人打字，别端着一副朗诵腔。',
}

const LEVELS = [
  { label: '轻度 · 阴阳不带脏口', value: '1' },
  { label: '中度 · 带傻逼装逼', value: '2' },
  { label: '重度 · 脏到底', value: '3' },
]

const scanCache = readScan()
// 默认选已经有扫描数据的应用，没有就抖音
const DEFAULT_APP = APPS.find((a) => (scanCache[a.value]?.groups || []).length > 0) || APPS[0]
// 启动时用 job 文件回填面板，避免“面板一条、派活另一条”
function readJobSeed() {
  try {
    return JSON.parse(fs.readFileSync(JOB_FILE, 'utf8')) || {}
  } catch {
    return {}
  }
}
const JOB_SEED = readJobSeed()

const state = {
  app: DEFAULT_APP.value,
  appLabel: DEFAULT_APP.label,
  appGroups: { [DEFAULT_APP.value]: (scanCache[DEFAULT_APP.value]?.groups || []).slice(0, 300) },
  group: '',
  groups: (scanCache[DEFAULT_APP.value]?.groups || PRESET_GROUPS).slice(0, 300),
  privates: (scanCache[DEFAULT_APP.value]?.privates || []).slice(0, 300),
  targets: (scanCache[DEFAULT_APP.value]?.targets || PRESET_TARGETS).slice(0, 10),
  rounds: Number(JOB_SEED.rounds) > 0 ? Number(JOB_SEED.rounds) : 20,
  level: Number(JOB_SEED.level) > 0 ? Number(JOB_SEED.level) : 2,
  persona: JOB_SEED.persona || 'none',
  chatMode: JOB_SEED.chatMode !== undefined ? !!JOB_SEED.chatMode : false,
  fold: true,  // 详细设置默认折叠，避免面板条目过多被截断
  mentionOnly: false,
  useStickers: true,
  stickerMode: 'both',
  stickerEvery: 5,
  openStep: '',   // 面板折叠：当前展开的是哪一步（空=全部折叠）
  stickers: [],
  visibleTargets: [],
  scanGroups: [],
  groupPage: 0,
  privatePage: 0,
  log: '选软件 → 选群 → 多选目标（可多人轰炸）→ 选条数 → 派活。',
}

// 把名字并进扫描结果的 privates（面板按钮和胶囊共用）
function addPrivateNames(names) {
  const clean = [...new Set((names || []).map((x) => String(x).trim()).filter(Boolean))].slice(0, 20)
  if (clean.length === 0) return 0
  const scan = readScan()
  const node = scan[state.app] || (scan[state.app] = { groups: [], privates: [], targets: [], byGroup: {} })
  const before = new Set(node.privates || [])
  node.privates = [...new Set([...clean, ...(node.privates || [])])].slice(0, 80)
  node.byGroup = node.byGroup || {}
  for (const n of clean) if (!node.byGroup[n] || node.byGroup[n].length === 0) node.byGroup[n] = [n]
  node.targets = [...new Set([...(node.targets || []), ...clean])].slice(0, 80)
  try {
    fs.mkdirSync(JOB_DIR, { recursive: true })
    fs.writeFileSync(SCAN_FILE, JSON.stringify(scan, null, 2))
  } catch (e) {
    log('写私聊失败：' + (e?.message || e))
    return 0
  }
  state.privates = (node.privates || []).slice(0, 300)
  state.scanGroups = [...new Set([...state.scanGroups, ...clean])].slice(0, 12)
  state.group = clean[0]
  state.visibleTargets = [clean[0]]
  const added = node.privates.filter((n) => !before.has(n)).length
  log(`已添加私聊 ${clean.join('、')}（共 ${node.privates.length} 个）`)
  return added
}

function log(text) {
  state.log = text
  try {
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${text}\n`)
  } catch {}
}


// 表情包：跟着群里别人用过的发，别每句都贴
function stickerLine() {
  const list = (state.stickers || []).slice(0, 12)
  return (
    '表情：回的时候偶尔配一个群里别人用过的表情包/梗图（点表情面板→收藏/最近，或直接引用别人发的那张），' +
    '一轮最多两三个，别每句都贴；' +
    (list.length > 0 ? `可用：${list.join('、')}。` : '还没扫过，可以先点面板里的「扫我自己的表情」。')
  )
}

// 人设说明合并成一段，避免面板条目太多被截断（“还有 N 项没有显示”）
function personaNote(st) {
  const head = introHint(st.persona)
  const demo = `首条示例：${firstMessage(st.persona, { group: st.group })}`
  const extra = st.persona === 'zhang' ? zhangTriggerHint() : ''
  return [head, demo, extra].filter(Boolean).join('\n')
}

function jobText() {
  const t = state.targets.length > 0 ? state.targets.join('、') : '未选'
  const personaLine = PERSONA_LINES[state.persona] ? [PERSONA_LINES[state.persona]] : []
  const atTarget = (state.privates || []).includes(state.group) || state.mentionOnly
  const isPrivate = (state.privates || []).includes(state.group)
  // 自由聊天模式下永远不生成“@某人开怼”，只写正常聊天
  const where = state.chatMode
    ? isPrivate
      ? `打开和「${state.group}」的聊天窗口`
      : `进群「${state.group || '未选'}」`
    : isPrivate
      ? `在群里找到「${state.group}」，用 @${state.group} 的方式直接开怼（不要点他的头像、不要试图开私聊，抖音那边点不开资料卡）`
      : state.mentionOnly && state.targets.length > 0
        ? `进这个群，用 @${state.targets[0]} 的方式开怼（不要点他的头像、不要试图开私聊）`
        : '进这个群'
  if (state.chatMode) {
    return [
      `开骂台指令：app=${state.appLabel}（${state.app}）；group=${state.group || '未选'}；模式=自由聊天（不指定目标）；` +
        `条数=${state.rounds}；${state.persona === 'neko' ? '火力=温和（猫娘人设，不骂人）' : state.persona === 'zhang' ? '火力=按人设（东北军腔，不带脏字，不用档位）' : `火力=${state.level}档`}`,
      `回话规则：整段执行期间不要输出任何回复/简报/进度，只连续发消息；发满 ${state.rounds} 条后只输出一行「完成 ${state.rounds} 条」。` +
    `\n执行要求：打开该应用 → ${where} → 往上滑读最近 3~5 屏对方在聊什么，摸清话题和语气，` +
        `然后顺着话题发言（默认不要 @ 任何人，直接说话，点名用绰号写在句子里就行），谁接你的话就接回谁、不要刷屏、不要重复同一句话；` +
        `先读 ${JOB_FILE} 确认参数。`,
      ...opsRulesPromptLines(),
      introPromptLine(state.persona, { group: state.group }),
      ...(state.persona === 'zhang' ? [zhangTriggerPromptLine()] : []),
      ...personaLine,
      ...(state.useStickers ? [stickerPromptLine(state.stickers || [], { mode: state.stickerMode }), freqPromptLine(state.stickerEvery), contextPromptLine(), cutePromptLine(), panelScrollLine()] : []),
      ].join('\n')
  }
  return [
    `开骂台指令：app=${state.appLabel}（${state.app}）；group=${state.group || '未选'}；target=${t}；` +
      (state.persona === 'neko'
        ? `条数=${state.rounds}；火力=温和（猫娘人设覆盖档位，不骂人）；模式=${state.targets.length > 1 ? '多人温柔轮流回应' : '自动接管手机并温柔逐条回应'}`
        : `条数=${state.rounds}；火力=${state.persona === 'zhang' ? '按人设（东北军腔，不带脏字，不用档位）' : `${state.level}档（1轻/2中/3狠）`}；模式=${state.targets.length > 1 ? '多人轰炸轮流回怼' : '自动接管手机并逐条回怼'}`),
    `执行要求：打开该应用 → ${where} → 顺着话题说话（不要 @ 人，点名写进句子里即可），谁说话就回谁；先读 ${JOB_FILE} 确认参数。`,
    ...opsRulesPromptLines(),
    introPromptLine(state.persona, { group: state.group }),
    ...(state.persona === 'zhang' ? [zhangTriggerPromptLine()] : []),
    ...personaLine,
    ...(state.useStickers ? [stickerPromptLine(state.stickers || [], { mode: state.stickerMode }), freqPromptLine(state.stickerEvery), contextPromptLine(), cutePromptLine(), panelScrollLine()] : []),
  ].join('\n')
}

function writeJob() {
  try {
    fs.mkdirSync(JOB_DIR, { recursive: true })
    fs.writeFileSync(
      JOB_FILE,
      JSON.stringify(
        {
          createdAt: new Date().toISOString(),
          app: state.app,
          appLabel: state.appLabel,
          group: state.group,
          target: state.targets[0] || '',
          targets: state.targets,
          rounds: state.rounds,
          level: state.level,
          persona: state.persona,
          chatMode: state.chatMode,
          mode: state.chatMode ? 'free-chat' : state.targets.length > 1 ? 'multi' : 'auto-phone',
        },
        null,
        2,
      ),
    )
    return true
  } catch (e) {
    log('写任务文件失败：' + (e?.message || String(e)))
    return false
  }
}

// 从输入框草稿里读参数：`30 @甲 @乙` 或 `条数30 目标甲 目标乙`
function parseDraft(draft) {
  const text = String(draft ?? '')
  const rounds = text.match(/(\d{1,3})\s*条?/) ? Number(text.match(/(\d{1,3})\s*条?/)[1]) : null
  const names = [...text.matchAll(/@([^\s@，,、]+)/g)].map((m) => m[1].trim())
  // 群名：支持「群=xxx」「群:xxx」「群名 xxx」
  const g = text.match(/(?:群名|群)\s*[=:：]?\s*([^\s@，,、]{2,30})/)
  return { rounds: rounds && rounds > 0 ? Math.min(rounds, 200) : null, names, group: g ? g[1].trim() : null }
}


function picked(event) {
  const raw = event?.value
  if (Array.isArray(raw)) return raw.map(String)
  if (raw && typeof raw === 'object') {
    if (Array.isArray(raw.value)) return raw.value.map(String)
    if (Array.isArray(raw.values)) return raw.values.map(String)
    if (raw.value != null) return [String(raw.value)]
    if (raw.selected != null) return [String(raw.selected)]
  }
  if (raw != null && raw !== '') return [String(raw)]
  return []
}

export function apply(ctx) {
  ctx.inject(['dshGo'], (ctx) => {
    ctx.dshGo.strip('roast-state', (scope, emit, caps) => {
      const zh = !String(caps?.locale ?? '').startsWith('en')
      const paint = () =>
        emit({
          text: zh
            ? `${state.group || '未选群'} · ${state.targets.length} 人 · ${state.rounds} 条`
            : `${state.group || 'no group'} · ${state.targets.length} · ${state.rounds}`,
          icon: 'sparkle',
        })
      paint()
      const timer = setInterval(paint, 8000)
      return () => clearInterval(timer)
    })

    ctx.dshGo.on('open-console', () => ({ open: 'panel:roast' }))

    // 胶囊：把输入框里写的名字加进私聊列表（空格 / 逗号 / 、/ @ 分隔）
    ctx.dshGo.on('add-private', (scope) => {
      const names = String(scope?.draft ?? '').split(/[\s,，、@]+/)
      if (names.filter((x) => x.trim()).length === 0) return { toast: '先在输入框写私聊名，再点「加私聊」' }
      const added = addPrivateNames(names)
      return { toast: added > 0 ? `已添加 ${added} 个私聊` : '这些已经在私聊列表里了' }
    })

    // 胶囊：从输入框草稿套用参数（条数 + @目标）
    ctx.dshGo.on('from-draft', (scope, event) => {
      const draft = String(scope.draft ?? '')
      if (draft.trim() === '') return { toast: '先在输入框写：条数 10 @甲 @乙' }
      const { rounds, names, group } = parseDraft(draft)
      if (rounds) state.rounds = rounds
      if (group) {
        state.group = group
        if (!state.groups.includes(group)) state.groups = [group, ...state.groups].slice(0, 12)
      }
      if (names.length > 0) {
        const merged = [...new Set([...names, ...state.targets])].slice(0, 6)
        state.targets = merged
      }
      writeJob()
      log(`草稿套用：条数 ${state.rounds}，目标 ${state.targets.length} 人${group ? '，群 ' + group : ''}`)
      return { toast: `已套用：${state.rounds} 条 / ${state.targets.length} 人` }
    })

    ctx.dshGo.panel('roast', {
      view: (scope, caps) => {
        const zh = !String(caps?.locale ?? '').startsWith('en')
        // 每次打开面板都重读扫描结果，避免“扫完不更新”
        const scanNow = readScan()
        const freshGroups = (scanNow[state.app]?.groups || []).slice(0, 300)
        const freshPrivates = (scanNow[state.app]?.privates || []).slice(0, 300)
        const freshTargets = (scanNow[state.app]?.targets || []).slice(0, 8)
        if (freshGroups.length > 0) state.groups = freshGroups
        state.privates = freshPrivates
        state.stickers = (scanNow[state.app]?.stickers || []).slice(0, 24)
        // 只认真正扫到的名单；没扫过就空着，让用户去扫，不再拿预设名单充数
        const gAll = state.groups || []
        const pAll = state.privates || []
        const gPages = Math.max(1, Math.ceil(gAll.length / 8))
        const pPages = Math.max(1, Math.ceil(pAll.length / 8))
        const gPage = Math.min(Math.max(0, state.groupPage || 0), gPages - 1)
        const pPage = Math.min(Math.max(0, state.privatePage || 0), pPages - 1)
        const gSlice = gAll.slice(gPage * 8, gPage * 8 + 8)
        const pSlice = pAll.slice(pPage * 8, pPage * 8 + 8)
        const byGroup = scanNow[state.app]?.byGroup || {}
        const rawTargets = state.group && byGroup[state.group] ? byGroup[state.group] : []
        const groupTargets = stripOwnNames(rawTargets, state.app).slice(0, 8)
        const droppedOwn = rawTargets.length - stripOwnNames(rawTargets, state.app).length
        state.visibleTargets = groupTargets
        const scanned = groupTargets.length > 0
        // 每一个选项组都折叠成一行，点开才展开
        // 所有选项组都可折叠：折叠=一行按钮，展开=标题+选项+收起
        const step = (id, title, cur, nodes) => {
          const body = Array.isArray(nodes) ? nodes : [nodes]
          const open = state.openStep === id
          const head = {
            type: 'actions',
            items: [{
              label: open ? `${title} · ${cur} · 收起` : `${title} · ${cur}`,
              action: { id: 'openStep', args: { id } },
              style: open ? 'primary' : 'plain',
            }],
          }
          return open ? [head, ...body] : [head]
        }
        return {
          type: 'stack',
          title: zh ? '开骂台' : 'Roast console',
          children: [
            ...(noticeDismissed() ? [] : [
              { type: 'text', text: zh ? '主页事项⚠' : 'Notice' },
              { type: 'text', text: zh ? '1. 在执行自动程序时请勿触碰屏幕，如果卡死超过 30 秒请重启插件' : '1. Do not touch the screen while auto-running; if stuck over 30s, restart the plugin' },
              { type: 'text', text: zh ? '2. 第一次使用需要扫描应用 群聊/私信，点击一键扫描' : '2. First run needs a scan of the app chats' },
              { type: 'options', id: 'scanApp', selected: [state.app], options: APPS.map((a) => ({ label: a.label, value: a.value })) },
              { type: 'actions', items: [
                { label: zh ? '一键扫描' : 'Scan now', action: 'quickScan' },
                { label: zh ? '知道了' : 'Got it', action: 'noticeOk' },
              ] },
              { type: 'callout', text: zh ? '—— 下面是开骂台本体 ——' : '---- console ----', tone: 'info' },
            ]),
            ...step(zh ? '第1步 软件' : 'step1', zh ? '第1步 软件' : 'Step 1 app', state.appLabel, { type: 'options', id: 'app', selected: [state.app], options: APPS.map((a) => ({ label: a.label, value: a.value })) }),

            { type: 'text', text: zh ? `第 2 步 选群聊（${gAll.length} 个${gPages > 1 ? `，第 ${gPage + 1}/${gPages} 页` : ''}；当前：${state.group || '未选'}）` : 'Step 2 groups' },
            { type: 'options', id: 'group', multi: true, selected: state.scanGroups.filter((g) => gAll.includes(g)).slice(0, 8), options: (gSlice.length > 0 ? gSlice.map((g) => ({ label: g, value: g })) : [{ label: zh ? '（这个App还没扫描）' : 'not scanned', value: '' }]) },
            { type: 'actions', items: [
              ...(gPages > 1 ? [{ label: zh ? `换一批群聊（${gPage + 1}/${gPages}）` : 'Next groups', action: 'groupPage' }] : []),
              { label: zh ? '扫描群聊备注（获取成员名单）' : 'Scan members', action: 'scanPicked' },
            ] },
            { type: 'text', text: zh ? `选私聊（${pAll.length} 个${pPages > 1 ? `，第 ${pPage + 1}/${pPages} 页` : ''}）` : 'Private chats' },
            { type: 'options', id: 'private', multi: true, selected: state.scanGroups.filter((p) => pAll.includes(p)).slice(0, 8), options: (pSlice.length > 0 ? pSlice.map((p) => ({ label: p, value: p })) : [{ label: zh ? '（还没扫到私聊）' : 'no private chats', value: '' }]) },
            { type: 'actions', items: [
              ...(pPages > 1 ? [{ label: zh ? `换一批私聊（${pPage + 1}/${pPages}）` : 'Next chats', action: 'privatePage' }] : []),
              { label: zh ? '添加私聊（用输入框里的名字）' : 'Add private chat', action: 'addPrivate' },
            ] },

            { type: 'text', text: zh ? (state.chatMode ? '第 3 步 选目标（已开自由聊天，不用选人）' : scanned ? `第 3 步 选目标（本群已扫到 ${state.visibleTargets.length} 人）` : '第 3 步 选目标（还没扫描）') : 'Step 3 targets' },
            ...(droppedOwn > 0 ? [{ type: 'text', text: zh ? `（已剔除自己发的 ${droppedOwn} 条，不算目标人）` : `own msgs skipped: ${droppedOwn}` }] : []),
            { type: 'actions', items: [
              { label: zh ? (state.chatMode ? '✓ 自由聊天：看别人聊，自己接话' : '不选人 · 看别人聊自己接话') : 'Free chat', action: 'toggleChat' },
              { label: zh ? (state.mentionOnly ? '✓ 群里 @ 着骂（不点头像开私聊）' : '改为私聊方式') : 'Mention mode', action: 'toggleMention' },
            ] },
            scanned
              ? { type: 'options', id: 'target', multi: true, selected: state.targets.filter((t) => state.visibleTargets.includes(t)).slice(0, 8), options: state.visibleTargets.map((t) => ({ label: t, value: t })) }
              : { type: 'callout', text: zh ? '需要扫描群聊成员列表：先勾选上面的群，点「扫描群聊备注（获取成员名单）」' : 'Scan group members first', tone: 'warn' },

            ...step(zh ? '第4步 条数' : 'step4', zh ? '第4步 条数' : 'Step 4 rounds', `${state.rounds} 条`, { type: 'options', id: 'rounds', selected: [String(state.rounds)], options: ROUND_CHOICES.map((n) => ({ label: `${n} 条`, value: String(n) })) }),

            ...step(zh ? '第5步 火力' : 'step5', zh ? (state.persona === 'zhang' ? '第5步 火力（张学良按人设，不用档位）' : '第5步 火力') : 'Step 5 intensity', `${state.level} 档`, { type: 'options', id: 'level', selected: [String(state.level)], options: LEVELS }),

            ...step(zh ? '第6步 人设' : 'step6', zh ? '第6步 人设' : 'Step 6 persona', (PERSONAS.find((x) => x.value === state.persona) || {}).label || state.persona, { type: 'options', id: 'persona', selected: [state.persona], options: PERSONAS }),
            { type: 'text', text: zh ? opsRulesHint() : 'Ops rules: never type over the draft, halt means halt, only act while holding the screen', tone: 'muted' },
            { type: 'text', text: zh ? requirementHint() : `${REQUIREMENTS.length} requirements written`, tone: 'muted' },
            ...(state.fold ? [] : [{ type: 'text', text: zh ? personaNote(state) : 'First message: self-intro' }]),
            ...step('表情开关', zh ? '第7步 表情开关' : 'Emoji on/off', state.useStickers ? '配自己的' : '不配', { type: 'options', id: 'stickers', selected: [state.useStickers ? 'on' : 'off'], options: [
              { label: zh ? '不配' : 'Off', value: 'off' },
              { label: zh ? '配自己的表情' : 'Own emoji', value: 'on' },
            ] }),
            ...step('表情种类', zh ? '表情种类' : 'Emoji kind', modeLabel(state.stickerMode), { type: 'options', id: 'stickerMode', selected: [state.stickerMode], options: STICKER_MODES }),
            ...step('表情频率', zh ? '表情频率' : 'Emoji freq', freqLabel(state.stickerEvery), { type: 'options', id: 'stickerEvery', selected: [String(state.stickerEvery)], options: STICKER_FREQ_OPTIONS }),
            { type: 'text', text: zh ? `自带 ${stickerPoolOf(readScan()[state.app] || {}).length} 个` : 'own emoji', tone: 'muted' },
            { type: 'actions', items: [
              { label: zh ? (state.fold ? `＋ 展开详细设置（人设说明 · 表情包）` : '－ 收起详细设置') : 'Details', action: 'toggleFold' },
              ...(state.fold ? [] : [{ label: zh ? '扫我自己的表情' : 'Scan my emoji', action: 'scanStickers' }]),
            ] },

            { type: 'keyValue', items: [
              [zh ? '软件' : 'app', state.appLabel],
              [zh ? '群' : 'group', state.group || '—'],
              [zh ? '目标' : 'targets', state.chatMode ? '自由聊天（不指定）' : state.targets.length ? state.targets.map((t) => t.split('(')[0]).join('、') : '—'],
              [zh ? '条数' : 'rounds', String(state.rounds)],
              [zh ? '火力' : 'level', state.persona === 'neko' ? '温和' : state.persona === 'zhang' ? '按人设' : (LEVELS.find((l) => l.value === String(state.level))?.label.split(' · ')[0] || '中度')],
              [zh ? '人设' : 'persona', PERSONAS.find((x) => x.value === state.persona)?.label.split(' · ')[0] || '无人设'],
              [zh ? '方式' : 'mode', state.chatMode ? '自由聊天' : state.mentionOnly ? '群里 @' : '私聊'],
              [zh ? '表情' : 'stickers', state.useStickers ? `开（${stickerPoolOf(readScan()[state.app] || {}).length} 个 · ${modeLabel(state.stickerMode)} · ${freqLabel(state.stickerEvery)}）` : '关'],
            ] },

            { type: 'text', text: zh ? '要别的条数：在输入框写「45 条 @甲 @乙」，再点胶囊「按草稿设置」' : 'Custom numbers: type "45 @a @b" then tap the capsule', tone: 'muted' },
            { type: 'callout', text: state.log, tone: 'info' },

            { type: 'text', text: zh ? `已勾选待扫描 ${state.scanGroups.length} 个群` : `queued ${state.scanGroups.length}` , tone: 'muted' },
            { type: 'actions', items: [
              { label: zh ? '派活' : 'Dispatch', action: 'dispatch', style: 'primary' },
              { label: zh ? '清空目标' : 'Clear', action: 'clear' },
            ] },
          ],
        }
      },
      data: () => {},
      actions: {
        app: (scope, event) => {
          const v = picked(event)[0] || ''
          const f = APPS.find((a) => a.value === v)
          if (f) {
            const scan = readScan()
            state.app = f.value
            state.appLabel = f.label
            state.groups = (scan[f.value]?.groups || []).slice(0, 300)
            state.privates = (scan[f.value]?.privates || []).slice(0, 300)
            state.targets = (scan[f.value]?.targets || []).slice(0, 10)
            state.group = ''
            state.groupPage = 0
            state.privatePage = 0
            log(state.groups.length > 0 ? `已切到${f.label}，读到 ${state.groups.length} 个群` : `已切到${f.label}，还没扫描，点「扫当前App」`)
          }
          return { toast: '软件已选', refresh: true }
        },
        group: (scope, event) => {
          const chosen = picked(event)
          if (chosen.length === 0) {
            state.scanGroups = []
            state.group = ''
            state.visibleTargets = []
            log('已清空群选择')
            return { toast: '已清空', refresh: true }
          }
          const keepPriv = state.scanGroups.filter((x) => (state.privates || []).includes(x))
          state.scanGroups = [...chosen, ...keepPriv].slice(0, 12)
          state.group = chosen[0]
          const scan = readScan()
          const pool = (scan[state.app]?.byGroup?.[chosen[0]] || []).slice(0, 8)
          state.visibleTargets = pool
          state.targets = state.targets.filter((t) => pool.length === 0 || pool.includes(t))
          log(pool.length > 0 ? `已勾选 ${chosen.length} 个群，当前群 ${chosen[0]}（已扫到 ${pool.length} 人）` : `已勾选 ${chosen.length} 个群，当前群 ${chosen[0]}（还没扫描成员）`)
          return { toast: `已勾选 ${chosen.length} 个群`, refresh: true }
        },
        private: (scope, event) => {
          const chosen = picked(event).filter(Boolean)
          const keepGroups = state.scanGroups.filter((x) => (state.groups || []).includes(x))
          state.scanGroups = [...keepGroups, ...chosen].slice(0, 12)
          if (chosen.length > 0) {
            state.group = chosen[0]
            const pool = (readScan()[state.app]?.byGroup?.[chosen[0]] || []).slice(0, 8)
            state.visibleTargets = pool
            if (pool.length > 0) state.targets = pool.slice(0, 8)
            log(`已选私聊 ${chosen.join('、')}（对方：${pool.join('、') || '未扫到'}）`)
          } else {
            log('已清空私聊选择')
          }
          return { toast: chosen.length ? `私聊 ${chosen.length} 个` : '已清空私聊', refresh: true }
        },
        stickers: (scope, event) => {
          state.useStickers = (picked(event)[0] || 'off') === 'on'
          log(state.useStickers ? '表情包：开（跟着群友发）' : '表情包：关')
          return { toast: state.useStickers ? '会配自己的表情' : '不配表情', refresh: true }
        },
        openStep: (scope, event) => {
          const raw = event?.value
          let id = ''
          if (raw && typeof raw === 'object') id = String(raw.id ?? raw.value ?? '')
          else if (Array.isArray(raw)) id = String(raw[0] ?? '')
          else if (raw != null) id = String(raw)
          state.openStep = state.openStep === id ? '' : id
          return { refresh: true }
        },
        stickerEvery: (scope, event) => {
          const v = (picked(event)[0] || '').trim()
          const n = Math.max(0, Math.min(50, Number(v) || 0))
          state.stickerEvery = n
          state.useStickers = true
          writeJob()
          return { toast: `表情频率：${freqLabel(n)}`, refresh: true }
        },
        stickerMode: (scope, event) => {
          const v = (picked(event)[0] || '').trim()
          const hit = STICKER_MODES.find((x) => x.value === v)
          if (!hit) return { toast: '没认出这个选项' }
          state.stickerMode = hit.value
          state.useStickers = true
          writeJob()
          return { toast: `表情种类：${modeLabel(hit.value)}`, refresh: true }
        },
        scanStickers: () => {
          const order = [
            `开骂台扫描表情包：app=${state.appLabel}（${state.app}）；group=${state.group || '未选'}；`,
            '进这个群往上滑 3~5 屏，把别人发过的自定义表情包/梗图整理出来（记名字、常用语或画面描述），',
            `写进 ${SCAN_FILE} 的 stickers["${state.app}"]（数组），扫完报数量。`,
          ].join('')
          log('已派表情包扫描：' + state.group)
          return { insert: order, toast: '表情包扫描指令进输入框' }
        },
        toggleMention: () => {
          state.mentionOnly = !state.mentionOnly
          log(state.mentionOnly ? '方式：群里 @ 着骂，不点对方头像' : '方式：打开私聊')
          return { toast: state.mentionOnly ? '已切成群里 @' : '已切成私聊', refresh: true }
        },
        toggleChat: () => {
          state.chatMode = !state.chatMode
          log(state.chatMode ? '自由聊天模式：不指定目标，读最近消息后自己接话' : '已回到按目标模式')
          return { toast: state.chatMode ? '自由聊天模式已开' : '已回到选目标模式', refresh: true }
        },
        groupPage: () => {
          const total = (state.groups || []).length
          const pages = Math.max(1, Math.ceil(total / 8))
          state.groupPage = ((state.groupPage || 0) + 1) % pages
          log(`群聊第 ${state.groupPage + 1}/${pages} 页`)
          return { toast: `第 ${state.groupPage + 1}/${pages} 页`, refresh: true }
        },
        privatePage: () => {
          const total = (state.privates || []).length
          const pages = Math.max(1, Math.ceil(total / 8))
          state.privatePage = ((state.privatePage || 0) + 1) % pages
          log(`私聊第 ${state.privatePage + 1}/${pages} 页`)
          return { toast: `第 ${state.privatePage + 1}/${pages} 页`, refresh: true }
        },
        target: (scope, event) => {
          state.targets = picked(event).slice(0, 8)
          log(`目标 ${state.targets.length} 人：${state.targets.map((t) => t.split('(')[0]).join('、')}`)
          return { toast: `已选 ${state.targets.length} 人`, refresh: true }
        },
        rounds: (scope, event) => {
          const n = Number(picked(event)[0] || 0)
          if (n > 0) {
            state.rounds = n
            log('条数：' + n)
          }
          return { toast: `条数 ${n}`, refresh: true }
        },
        level: (scope, event) => {
          const v = picked(event)[0] || ''
          const n = Number(v)
          if (state.persona === 'neko' && n > 1) {
            log('猫娘人设下不骂人，火力保持温和')
            return { toast: '猫娘人设不骂人喵，火力固定温和', refresh: true }
          }
          if (n >= 1 && n <= 3) {
            state.level = n
            log('火力档位：' + n + '（' + (LEVELS.find((l) => l.value === v)?.label || '') + '）')
          }
          return { toast: '火力 ' + n + ' 档', refresh: true }
        },
        persona: (scope, event) => {
          const v = picked(event)[0] || 'none'
          if (PERSONAS.some((x) => x.value === v)) {
            state.persona = v
            if (v === 'neko' && state.level !== 1) {
              state.level = 1
              log('人设：猫娘（火力已压到温和，不骂人）')
            } else if (v === 'zhang') {
              log('人设：张学良（老东北军腔，火力仍按档位）')
            } else {
              log('人设：' + (PERSONAS.find((x) => x.value === v)?.label || v))
            }
          }
          const pLabel = PERSONAS.find((x) => x.value === v)?.label || ''
          return { toast: v === 'neko' ? '猫娘人设已开喵' : v === 'none' ? '已关掉人设' : `人设：${pLabel.split(' · ')[0]}` , refresh: true }
        },
        scan: () => {
          const order = [
            `开骂台扫描：app=${state.appLabel}（${state.app}）；请打开这个应用，把会话列表和最近说话的人扫出来，`,
            '要求自动往下滑屏 3~5 屏，把每屏的群名和发消息的人都收进来去重，',
            `写进 ${SCAN_FILE}，形如 {"${state.app}":{"groups":["群名…"],"targets":["昵称…"]}}`,
            '扫完把群数和人数报给我。',
          ].join('')
          log('已发出扫描指令：' + state.appLabel)
          return { insert: order, toast: '扫描指令进输入框，发出去我就去扫' }
        },
        toggleFold: () => {
          state.fold = !state.fold
          log(state.fold ? '已收起详细设置' : '已展开：人设说明 + 表情包')
          return { toast: state.fold ? '已收起' : '已展开', refresh: true }
        },
        noticeOk: () => {
          dismissNotice()
          log('公告已确认，下次不再弹')
          return { toast: '知道了', refresh: true }
        },
        scanApp: (scope, event) => {
          const v = picked(event)[0] || ''
          const f = APPS.find((a) => a.value === v)
          if (f) {
            state.app = f.value
            state.appLabel = f.label
            log('扫描目标应用：' + f.label)
          }
          return { toast: '应用已选', refresh: true }
        },
        quickScan: () => {
          const scan = readScan()
          const list = [...(scan[state.app]?.groups || state.groups || []), ...(scan[state.app]?.privates || [])].slice(0, 16)
          try {
            fs.writeFileSync(path.join(JOB_DIR, 'roast-scan-request.json'), JSON.stringify({ app: state.app, appLabel: state.appLabel, groups: list, fast: false, createdAt: new Date().toISOString() }, null, 2))
          } catch (e) {
            log('写扫描请求失败：' + (e?.message || e))
            return { toast: '写请求失败' }
          }
          log(`一键扫描已发：${state.appLabel}（${list.length} 个会话）`)
          return { insert: `开骂台扫描：app=${state.appLabel}（${state.app}）；把会话列表和最近说话的人扫出来，自动往下滑 3~5 屏去重，写进 ${SCAN_FILE}，扫完报群数和人数。`, toast: `一键扫描 ${state.appLabel}` }
        },
        scanPicked: () => {
          const list = state.scanGroups.length > 0 ? state.scanGroups : state.group ? [state.group] : []
          if (list.length === 0) return { toast: '先在第二步勾选群（可多选）' }
          try {
            fs.writeFileSync(path.join(JOB_DIR, 'roast-scan-request.json'), JSON.stringify({ app: state.app, appLabel: state.appLabel, groups: list, createdAt: new Date().toISOString() }, null, 2))
          } catch (e) {
            log('写扫描请求失败：' + (e?.message || String(e)))
            return { toast: '写请求失败' }
          }
          const order = `开骂台扫描选群：app=${state.appLabel}（${state.app}）；groups=${list.join('、')}；进每个群往上滑 3~5 屏收集发言人，写进 roast-scan.json 的 byGroup，扫完报每个群的人数。`
          log(`已派扫描任务：${list.length} 个群`)
          return { insert: order, toast: `已排 ${list.length} 个群的扫描` }
        },
        // 添加私聊：优先用输入框里的名字；面板拿不到草稿时提示用胶囊「加私聊」
        addPrivate: (scope, event) => {
          const draft = String(scope?.draft ?? event?.draft ?? '').trim()
          if (draft === '') return { toast: '在输入框写名字，点胶囊「加私聊」' }
          const added = addPrivateNames(draft.split(/[\s,，、@]+/))
          return { toast: added > 0 ? `已添加 ${added} 个私聊` : '已经在列表里了', refresh: true }
        },
        scanGroup: () => {
          if (state.group === '') return { toast: '先选群' }
          const order = [
            `开骂台扫描本群：app=${state.appLabel}（${state.app}）；group=${state.group}；`,
            '请进这个群，往上滑 3~5 屏，把每条消息的发言人昵称都收进来去重，',
            `写进 ${SCAN_FILE} 的 byGroup["${state.group}"]，扫完报人数。`,
          ].join('')
          log('已发出扫本群指令：' + state.group)
          return { insert: order, toast: '扫本群指令进输入框' }
        },
        dispatch: () => {
          if (state.group === '') return { toast: '先选群' }
          if (!state.chatMode && state.targets.length === 0) return { toast: '先选目标（或开自由聊天）' }
          writeJob()
          log(`派活：${state.targets.length} 人 / ${state.rounds} 条（已插入输入框，待你按发送）`)
          const t = jobText()
          if (t.length > 1900) {
            const trimmed = t.slice(0, 1900)
            return { insert: trimmed, copy: t, toast: '指令太长，已截断放进输入框，全文已复制' }
          }
          return { insert: t, toast: '已放进输入框 → 按发送键才会开始（插件不能替你按）' }
        },
        copy: () => {
          if (state.group === '') return { toast: '先选群' }
          writeJob()
          return { copy: jobText(), toast: '指令已复制' }
        },
        clear: () => {
          state.targets = []
          log('目标已清空')
          return { toast: '已清空', refresh: true }
        },
      },
    })

    // ── 「已读」面板：自己发的每条被多少人看了 + 表情池 ──
    ctx.dshGo.panel('readlog', {
      view: (scope, caps) => {
        const zh = !String(caps?.locale ?? '').startsWith('en')
        const log = readReads()
        const s = summarize(log)
        const pool = stickerPoolOf(readScan()[state.app] || {})
        const rows = log.slice(0, 12).map((x) => ({
          title: String(x.text || '').slice(0, 24),
          trailing: `${Number(x.read) || 0} 人已读`,
          tone: Number(x.read) > 0 ? 'good' : 'muted',
        }))
        return {
          type: 'stack',
          title: zh ? '已读' : 'Read receipts',
          children: [
            { type: 'text', text: zh ? readHint(log) : `Tracked ${s.count} · total ${s.total}` },
            { type: 'keyValue', items: [
              [zh ? '记录条数' : 'logged', String(s.count)],
              [zh ? '合计已读' : 'total reads', String(s.total)],
              [zh ? '零已读' : 'zero', String(s.zero)],
              [zh ? '表情池' : 'stickers', String(pool.length)],
            ] },
            rows.length > 0
              ? { type: 'list', items: rows }
              : { type: 'callout', text: zh ? '还没有记录：发完一条，把「N人已读」抄进来' : 'Nothing tracked yet', tone: 'info' },
            { type: 'text', text: zh ? stickerHint(pool, 0, state.stickerMode) : `${pool.length} stickers`, tone: 'muted' },
            { type: 'actions', items: [
              { label: zh ? '从群里抄一条已读' : 'Log a read', action: 'addRead', style: 'primary' },
              { label: zh ? '挑个表情' : 'Pick sticker', action: 'pickSticker' },
              { label: zh ? '清空记录' : 'Clear', action: 'clearReads' },
            ] },
          ],
        }
      },
      data: () => {},
      actions: {
        // 从输入框草稿抄一条：格式 `已读 3 这句是我发的`
        addRead: (scope) => {
          const draft = String(scope?.draft || '').trim()
          if (!draft) return { toast: '先在输入框写：已读 3 这句是我发的' }
          const n = parseReadCount(draft) || Number((draft.match(/^已读\s*(\d+)/) || [])[1] || 0)
          const text = draft.replace(/^已读\s*\d*\s*/, '').trim()
          if (!text) return { toast: '还差消息内容：已读 3 这句话' }
          const next = recordRead(readReads(), { text, read: n })
          writeReads(next)
          return { toast: `记下了：${text.slice(0, 8)} · ${n} 人已读`, refresh: true }
        },
        // 从池子里挑一个表情，把名字放进输入框（不发送）
        pickSticker: () => {
          const pool = stickerPoolOf(readScan()[state.app] || {})
          const recent = readReads().slice(0, 5).map((x) => x.text)
          const one = pickSticker(pool, recent)
          if (!one) return { toast: '表情池是空的，先扫一遍群友表情包' }
          return { insert: one, toast: `挑了一个：${one.slice(0, 10)}` }
        },
        clearReads: () => {
          writeReads([])
          return { toast: '已读记录清空', refresh: true }
        },
      },
    })
  })
}
