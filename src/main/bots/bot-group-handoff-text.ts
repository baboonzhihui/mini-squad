// A stopped chain in plain words, for what draws no room: the room history bots read, the manager's
// page, and clients that know no more than a paused line's text. Rooms translate their own.
import type {
  BotGroupArbitration,
  BotGroupHandoffFailure
} from '../../shared/bots/bot-group-handoff-hold'

const FAILURES: Record<BotGroupHandoffFailure, (manager: string) => string> = {
  limit: (manager) => `${manager}已经多次让这件事继续，还没有做完`,
  'bots-off': (manager) => `Bot 功能已关闭，${manager}没法判断`,
  'no-engine': (manager) => `${manager}现在没有可用的 AI 引擎`,
  timeout: (manager) => `${manager}没有在规定时间内答复`,
  'no-decision': (manager) => `${manager}的回复里没有明确的决定`,
  failed: (manager) => `${manager}这次没能完成判断`,
  restarted: (manager) => `${manager}判断时应用退出了，没有得出结果`,
  'member-gone': () => '要接手的成员已暂停、已停止，或不在这个群里'
}

export function handoffHoldText(
  { state, manager, repeated, reason, failure, redirect }: BotGroupArbitration,
  handoffs: number
): string {
  const why = reason ? `：${reason}` : ''
  switch (state) {
    case 'judging':
      return repeated
        ? `最近几次交接的内容几乎一样，${manager}正在判断要不要继续`
        : `已经自动交接 ${handoffs} 次，${manager}正在判断要不要继续`
    case 'continued':
      return `${manager}已放行${why}`
    case 'redirected':
      return `${manager}改由 ${redirect?.botName ?? ''} 接手：${redirect?.text ?? ''}${reason ? `（${reason}）` : ''}`
    case 'needs-you':
      return failure
        ? `自动交接已暂停，等你决定：${FAILURES[failure](manager)}${reason ? `（${reason}）` : ''}`
        : `${manager}建议你处理${why}`
    case 'taken-over':
      return '你已接手，没有自动继续'
  }
}
