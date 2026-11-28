// local-roast · 开骂台 v3
// 面板里可以：选软件 / 多选群聊目标（多人轰炸）/ 选条数（10·20·40·60·100），
// 还能在输入框写一句话当参数：`条数 30 @甲 @乙`，然后点胶囊「按草稿设置」自动套用。
// 插件只负责选与派活，真正发消息由会话里的助手接管手机（引擎里的插件没有网络/子进程权限）。
import fs from 'node:fs'
import path from 'node:path'

export const name = 'local-roast'

// 数据目录：默认 ~/.dsh/roast，可用 ROAST_DIR 覆盖
const JOB_DIR = process.env.ROAST_DIR || path.join(process.env.HOME || '.', '.dsh', 'roast')
const JOB_FILE = path.join(JOB_DIR, 'roast-job.json')
const LOG_FILE = path.join(JOB_DIR, 'roast-run.log')
const SCAN_FILE = path.join(JOB_DIR, 'roast-scan.json')
const NOTICE_FILE = path.join(JOB_DIR, 'roast-notice.json')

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
const LEVELS = [
  { label: '轻度 · 阴阳不带脏口', value: '1' },
  { label: '中度 · 带傻逼装逼', value: '2' },
  { label: '重度 · 脏到底', value: '3' },
]

const scanCache = readScan()
const state = {
  app: APPS[0].value,
  appLabel: APPS[0].label,
  appGroups: { [APPS[0].value]: (scanCache[APPS[0].value]?.groups || []).slice(0, 12) },
  group: '',
  groups: (scanCache[APPS[0].value]?.groups || PRESET_GROUPS).slice(0, 12),
  targets: (scanCache[APPS[0].value]?.targets || PRESET_TARGETS).slice(0, 10),
  rounds: 20,
  level: 2,
  visibleTargets: [],
  scanGroups: [],
  log: '选软件 → 选群 → 多选目标（可多人轰炸）→ 选条数 → 派活。',
}

function log(text) {
  state.log = text
  try {
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${text}\n`)
  } catch {}
}

function jobText() {
  const t = state.targets.length > 0 ? state.targets.join('、') : '未选'
  return [
    `开骂台指令：app=${state.appLabel}（${state.app}）；group=${state.group || '未选'}；target=${t}；` +
      `条数=${state.rounds}；火力=${state.level}档（1轻/2中/3狠）；模式=${state.targets.length > 1 ? '多人轰炸轮流回怼' : '自动接管手机并逐条回怼'}`,
    `执行要求：打开该应用 → 进这个群 → 对每个目标轮流发，并且谁说话就回谁；先读 ${JOB_FILE} 确认参数。`,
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
          mode: state.targets.length > 1 ? 'multi' : 'auto-phone',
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
        const freshGroups = (scanNow[state.app]?.groups || []).slice(0, 8)
        const freshTargets = (scanNow[state.app]?.targets || []).slice(0, 8)
        if (freshGroups.length > 0) state.groups = freshGroups
        // 只认真正扫到的名单；没扫过就空着，让用户去扫，不再拿预设名单充数
        const byGroup = scanNow[state.app]?.byGroup || {}
        const groupTargets = (state.group && byGroup[state.group] ? byGroup[state.group] : []).slice(0, 8)
        state.visibleTargets = groupTargets
        const scanned = groupTargets.length > 0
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
            { type: 'text', text: zh ? '第 1 步 选软件' : 'Step 1 app' },
            { type: 'options', id: 'app', selected: [state.app], options: APPS.map((a) => ({ label: a.label, value: a.value })) },

            { type: 'text', text: zh ? `第 2 步 选群（当前：${state.group || '未选'}）` : 'Step 2 group' },
            { type: 'options', id: 'group', multi: true, selected: state.scanGroups.slice(0, 8), options: (state.groups.length > 0 ? state.groups : ['（这个App还没扫描）']).slice(0, 8).map((g) => ({ label: g, value: g })) },
            { type: 'actions', items: [
              { label: zh ? '扫描群聊备注（获取成员名单）' : 'Scan members', action: 'scanPicked' },
            ] },

            { type: 'text', text: zh ? (scanned ? `第 3 步 选目标（本群已扫到 ${state.visibleTargets.length} 人）` : '第 3 步 选目标（还没扫描）') : 'Step 3 targets' },
            scanned
              ? { type: 'options', id: 'target', multi: true, selected: state.targets.filter((t) => state.visibleTargets.includes(t)).slice(0, 8), options: state.visibleTargets.map((t) => ({ label: t, value: t })) }
              : { type: 'callout', text: zh ? '需要扫描群聊成员列表：先勾选上面的群，点「扫描群聊备注（获取成员名单）」' : 'Scan group members first', tone: 'warn' },

            { type: 'text', text: zh ? `第 4 步 条数（当前 ${state.rounds}）` : `Step 4 rounds (${state.rounds})` },
            { type: 'options', id: 'rounds', selected: [String(state.rounds)], options: ROUND_CHOICES.map((n) => ({ label: `${n} 条`, value: String(n) })) },

            { type: 'text', text: zh ? '第 5 步 火力档位' : 'Step 5 intensity' },
            { type: 'options', id: 'level', selected: [String(state.level)], options: LEVELS },

            { type: 'keyValue', items: [
              [zh ? '软件' : 'app', state.appLabel],
              [zh ? '群' : 'group', state.group || '—'],
              [zh ? '目标' : 'targets', state.targets.length ? state.targets.map((t) => t.split('(')[0]).join('、') : '—'],
              [zh ? '条数' : 'rounds', String(state.rounds)],
              [zh ? '火力' : 'level', LEVELS.find((l) => l.value === String(state.level))?.label.split(' · ')[0] || '中度'],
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
            state.groups = (scan[f.value]?.groups || []).slice(0, 12)
            state.targets = (scan[f.value]?.targets || []).slice(0, 10)
            state.group = ''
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
          state.scanGroups = chosen.slice(0, 8)
          state.group = chosen[0]
          const scan = readScan()
          const pool = (scan[state.app]?.byGroup?.[chosen[0]] || []).slice(0, 8)
          state.visibleTargets = pool
          state.targets = state.targets.filter((t) => pool.length === 0 || pool.includes(t))
          log(pool.length > 0 ? `已勾选 ${chosen.length} 个群，当前群 ${chosen[0]}（已扫到 ${pool.length} 人）` : `已勾选 ${chosen.length} 个群，当前群 ${chosen[0]}（还没扫描成员）`)
          return { toast: `已勾选 ${chosen.length} 个群`, refresh: true }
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
          if (n >= 1 && n <= 3) {
            state.level = n
            log('火力档位：' + n + '（' + (LEVELS.find((l) => l.value === v)?.label || '') + '）')
          }
          return { toast: '火力 ' + n + ' 档', refresh: true }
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
          const list = (scan[state.app]?.groups || state.groups || []).slice(0, 12)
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
          if (state.targets.length === 0) return { toast: '先选目标' }
          writeJob()
          log(`派活：${state.targets.length} 人 / ${state.rounds} 条`)
          return { insert: jobText(), toast: '指令已进输入框，发出去就开骂' }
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
  })
}
