// The manager turn in progress belongs to the host, not to the page that asked: pages come and go as viewers.
import type { SquadManagerStreamFrame } from '../../shared/bots/squad-manager'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

type Emit = (frame: SquadManagerStreamFrame) => void

export type SquadManagerLiveTurn = {
  prompt: string
  stop: AbortController
  emit: Emit
  watch: (emit: Emit, signal?: AbortSignal) => Promise<void>
  close: () => void
}

const turns = new WeakMap<OrcaRuntimeService, Set<SquadManagerLiveTurn>>()

export function openSquadManagerTurn(
  runtime: OrcaRuntimeService,
  prompt: string
): SquadManagerLiveTurn {
  const live = turns.get(runtime) ?? new Set()
  turns.set(runtime, live)
  const viewers = new Set<Emit>()
  let start: SquadManagerStreamFrame | null = null
  let progress: SquadManagerStreamFrame | null = null
  let markClosed = (): void => {}
  const closed = new Promise<void>((resolve) => {
    markClosed = resolve
  })
  const turn: SquadManagerLiveTurn = {
    prompt,
    stop: new AbortController(),
    emit: (frame) => {
      if (frame.type === 'start') {
        start = frame
      } else if (frame.type === 'progress') {
        progress = frame
      }
      for (const viewer of viewers) {
        viewer(frame)
      }
    },
    watch: async (emit, signal) => {
      if (signal?.aborted) {
        return
      }
      for (const frame of [start, progress]) {
        if (frame) {
          emit(frame)
        }
      }
      viewers.add(emit)
      const left = new Promise<void>((resolve) => {
        signal?.addEventListener('abort', () => resolve(), { once: true })
      })
      await Promise.race([closed, left])
      viewers.delete(emit)
    },
    close: () => {
      live.delete(turn)
      markClosed()
    }
  }
  live.add(turn)
  return turn
}

export function liveSquadManagerTurn(runtime: OrcaRuntimeService): SquadManagerLiveTurn | null {
  return [...(turns.get(runtime) ?? [])].at(-1) ?? null
}

export function stopSquadManagerTurns(runtime: OrcaRuntimeService): boolean {
  const live = [...(turns.get(runtime) ?? [])]
  for (const turn of live) {
    turn.stop.abort()
  }
  return live.length > 0
}
