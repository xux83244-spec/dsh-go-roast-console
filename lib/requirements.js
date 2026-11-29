// requirements.js —— 用户需求总清单（单一口径，别再散在各处）
//
// 这里把用户逐条说过、要求插件必须遵守的东西列全。其它模块可以各自实现，
// 但“有没有漏”以这份清单为准；面板上显示条数，派活前也能一眼对一遍。
//
// 来源：本会话里用户直接下达的要求（2026-11-29）。

export const REQUIREMENTS = [
  { id: 'no-draft-touch', text: '用户打字时不动聊天栏：框里有别人的字就等，等他发出去、框空了再接着发。' },
  { id: 'stop-on-halt', text: '用户说「停/停下/停止」立刻停手，原地等下一句。' },
  { id: 'only-while-holding', text: '只在助手控屏时动作，不后台轮询、不补发、不留定时任务。' },
  { id: 'skip-own-messages', text: '不读用户自己账号发的消息（含手动打的），不解析、不匹配触发词、不当异常。' },
  { id: 'no-mid-asks', text: '不中途征询、不劝阻，按既定条数执行，做完一次性简报。' },
  { id: 'no-handoff', text: '不切回应用问意见：不弹确认、不调 handoff、不切回 DSH。' },
  { id: 'no-self-halt', text: '不擅自停手：管理员劝停、话题变味、没人接话、被质疑身份都不算停手理由。' },
  { id: 'finish-before-return', text: '任务没做完不回头：条数没发满不结束、不切回 DSH、不交还屏幕。' },
  { id: 'own-stickers-only', text: '表情只用自己账号面板里的（经典/互动/自己添加的自定义），不引群友的图。' },
  { id: 'scan-own-only', text: '采表情只扫自己的面板，不翻聊天记录、不按返回、不为找表情滚屏。' },
  { id: 'no-limetime-emoji', text: '不用甄嬛传这类活动联动表情（不是自己添加的）。' },
  { id: 'sticker-mode', text: '表情种类可选：只发自定义 / 只发系统 / 都发。' },
  { id: 'sticker-frequency', text: '表情频率可选：不发 / 每 3 条 / 每 5 条 / 每 10 条配一个，一批最多 3 个。' },
  { id: 'sticker-by-context', text: '表情要按别人说的内容挑：对不上就不发，不许随手乱点凑数。' },
  { id: 'custom-by-context', text: '自定义表情也按内容挑：只有配过关键词映射的编号才发，没配的不发，对不上就不发。' },
  { id: 'panel-scrollable', text: '表情面板能滚动：自定义表情可左右/上下滑看更多，只滑面板不翻聊天。' },
  { id: 'read-tracking', text: '每发一条顺手记「N 人已读」进流水，别人的消息不记。' },
  { id: 'self-intro-first', text: '每个群第一条必须自报身份（AI、非真人、当前人设），这条没发出去前不发别的。' },
  { id: 'zhang-trigger', text: '张学良人设下，别人提到蒋介石/汪精卫等名字就原样贴那 13 行，按人 20 秒冷却。' },
]

/** 派活指令里那几行（只给需要额外提醒的，不重复 ops-rules 已有的） */
export function requirementPromptLines() {
  return [
    '需求口径：表情种类按面板选、频率按面板选、表情按对方话题挑（对不上不发）、面板可滚动看更多；其余见操作铁律。',
  ]
}

/** 面板上的一行 */
export function requirementHint() {
  return `需求清单已写入 ${REQUIREMENTS.length} 条（打字/停手/控屏/跳过自己消息/不征询/不停手/做完再回/表情全规则/已读/开场身份）`
}

/** 缺项自查：返回没有对应实现的 id（目前只做清单校验） */
export function missingRequirements(implementedIds = []) {
  const has = new Set(implementedIds)
  return REQUIREMENTS.filter((r) => !has.has(r.id)).map((r) => r.id)
}
