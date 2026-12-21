import { describe, expect, it } from 'vitest'
import {
  canTransitionSquadTask,
  isSquadTaskTerminal,
  SQUAD_TASK_STATES,
  type SquadTaskState
} from './task-state'

describe('squad task state machine', () => {
  it('keeps the primary flow acyclic and only allows blocked tasks to resume', () => {
    expect(canTransitionSquadTask('待分派', '进行中')).toBe(true)
    expect(canTransitionSquadTask('进行中', '待技术评审')).toBe(true)
    expect(canTransitionSquadTask('待技术评审', '待测试')).toBe(true)
    expect(canTransitionSquadTask('待测试', '待产品验收')).toBe(true)
    expect(canTransitionSquadTask('待产品验收', '已完成')).toBe(true)
    expect(canTransitionSquadTask('待测试', '已完成')).toBe(false)
    expect(canTransitionSquadTask('已阻塞', '进行中')).toBe(true)
    expect(canTransitionSquadTask('已完成', '返修中')).toBe(false)
    expect(isSquadTaskTerminal('已完成')).toBe(true)
    expect(isSquadTaskTerminal('已阻塞')).toBe(false)
  })

  it('returns every non-terminal state to an earlier or blocking state on failure', () => {
    const active = SQUAD_TASK_STATES.filter((state) => state !== '已完成' && state !== '已阻塞')
    for (const state of active) {
      expect(canTransitionSquadTask(state, '已阻塞'), state).toBe(true)
    }
    const stages: SquadTaskState[] = ['待技术评审', '待测试', '待产品验收']
    for (const stage of stages) {
      expect(canTransitionSquadTask(stage, '返修中'), stage).toBe(true)
    }
  })
})
