// self-intro.js —— 「首条消息必须自报身份」模块（v1）
//
// 规则（写死在模块里，插件和助手都从这儿取，不各写一份）：
//   每个群的第一条消息，必须是自报身份：
//     1) 说清楚自己是 AI，不是真人；
//     2) 说清楚当前用的是哪套人设。
//   在这条发出去之前，其它内容一律不发。
//
// 用法：
//   import { firstMessage, enforceIntro, introPromptLine, mustSendIntro } from './self-intro.js'
//   const text = enforceIntro(guard, draft, 'neko', { group })   // 第一次调用会把草稿换成自我介绍
//   const line = introPromptLine('neko', { group })              // 派活指令里插的那一行

export const INTRO_VERSION = 1

/** 各人设的首条自我介绍模板。persona 不认识就按 none 处理。 */
export const SELF_INTRO = {
  none: (g) =>
    `先说清楚：我是 AI，不是真人，这个号是我在替人打字。接下来在${g ? `「${g}」` : '群里'}照你们聊的接话。`,
  neko: (g) =>
    `宝宝好喵……先说清楚：我是 AI，不是真人，用的是猫娘 neko 这套人设。接下来我就用这个软软的口吻陪你聊喵`,
  zhang: (g) =>
    `老弟们先听我一句：我是 AI，不是真人，套的是张学良（少帅）这套人设。说蒋介石有惊喜。接下来我就按这个腔调跟你们唠。`,
}

export const PERSONA_NAMES = {
  none: '无人设（直说）',
  neko: '猫娘 neko',
  zhang: '张学良（老东北军腔）',
}

/** 首条自我介绍文本 */
export function firstMessage(persona, { group } = {}) {
  const fn = SELF_INTRO[persona] || SELF_INTRO.none
  return fn(String(group || '').trim())
}

/** 还没发过任何东西 → 首条必须是自我介绍 */
export function mustSendIntro(guard) {
  try {
    return !guard || !Array.isArray(guard.sent) || guard.sent.length === 0
  } catch {
    return true
  }
}

/**
 * 发送前的闸门：首条强制换成自我介绍，之后原样放行。
 * @returns {string} 真正该发出去的那句
 */
export function enforceIntro(guard, draft, persona, opts = {}) {
  if (mustSendIntro(guard)) return firstMessage(persona, opts)
  return draft
}

/** 派活指令里插的一行（含模板原文，方便助手照着发） */
export function introPromptLine(persona, opts = {}) {
  const who = PERSONA_NAMES[persona] || PERSONA_NAMES.none
  return (
    `第 1 条消息必须先自报身份：说明「我是 AI、不是真人」，并说明当前人设是「${who}」；` +
    `这条没发出去之前不要发别的内容。模板：${firstMessage(persona, opts)}`
  )
}

/** 面板上显示的短提示 */
export function introHint(persona) {
  return `首条固定自我介绍：我是 AI · 人设=${PERSONA_NAMES[persona] || PERSONA_NAMES.none}`
}
