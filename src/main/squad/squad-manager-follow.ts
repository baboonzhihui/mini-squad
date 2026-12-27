import type { SquadManagerStreamFrame } from '../../shared/bots/squad-manager'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { squadManagerTalk } from './squad-manager-history'
import { liveSquadManagerTurn } from './squad-manager-live-turn'
import { readSquadManagerHistory, type SquadManagerOptions } from './squad-manager-runtime'

/** Watches the turn in progress; one that just ended reports the reply it saved. */
export async function followSquadManagerTurn(
  runtime: OrcaRuntimeService,
  emit: (frame: SquadManagerStreamFrame) => void,
  signal?: AbortSignal,
  options: SquadManagerOptions = {}
): Promise<void> {
  const live = liveSquadManagerTurn(runtime)
  if (live) {
    await live.watch(emit, signal)
    return
  }
  const { sessionId, agent, messages } = await readSquadManagerHistory(runtime, options)
  const last = squadManagerTalk(messages).at(-1)
  emit(
    last?.role === 'assistant' && sessionId && agent
      ? { type: 'done', sessionId, agent, message: last }
      : { type: 'error', code: 'turn_failed', message: '上一条消息没有收到回复，请重试。' }
  )
}
