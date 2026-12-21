// Squad task lifecycle shared by the manager prompt and future task-board persistence.
export const SQUAD_TASK_STATES = [
  '待分派',
  '进行中',
  '待技术评审',
  '待测试',
  '待产品验收',
  '返修中',
  '已阻塞',
  '已完成'
] as const

export type SquadTaskState = (typeof SQUAD_TASK_STATES)[number]

const TRANSITIONS: Record<SquadTaskState, readonly SquadTaskState[]> = {
  待分派: ['进行中', '已阻塞'],
  进行中: ['待技术评审', '待测试', '待产品验收', '返修中', '已阻塞'],
  待技术评审: ['待测试', '返修中', '已阻塞'],
  待测试: ['待产品验收', '返修中', '已阻塞'],
  待产品验收: ['已完成', '返修中', '已阻塞'],
  返修中: ['进行中', '待技术评审', '待测试', '待产品验收', '已阻塞'],
  已阻塞: ['待分派', '进行中', '待技术评审', '待测试', '待产品验收', '返修中'],
  已完成: []
}

export function canTransitionSquadTask(from: SquadTaskState, to: SquadTaskState): boolean {
  return TRANSITIONS[from].includes(to)
}

export function isSquadTaskTerminal(state: SquadTaskState): boolean {
  return state === '已完成'
}

/** One-line state guide injected into the manager prompt so role guidance matches the state machine. */
export const SQUAD_TASK_FLOW_GUIDE =
  '任务状态：待分派 → 进行中 → 待技术评审 → 待测试 → 待产品验收 → 已完成；评审、测试或验收不通过进入「返修中」，任意未完成状态可进入「已阻塞」，解除阻塞后回到原状态。项目经理按状态事件（待分派、阻塞、返修、验收不通过、全部完成）分派与协调。'
