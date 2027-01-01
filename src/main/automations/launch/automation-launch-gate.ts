// Every automation launch path receives one gate and asks it right before it starts an agent, sends a
// prompt, or delivers results, so a run that already failed (a launch step timed out) never acts late.

import type { AutomationLaunch } from './automation-launch'

const WITHDRAWN = 'This run had already failed to start, so Orca withdrew it.'

export class AutomationLaunchWithdrawnError extends Error {
  constructor() {
    super(WITHDRAWN)
    this.name = 'AbortError'
  }
}

export type AutomationLaunchGate = {
  /** Aborted once the gate is found closed; for launch steps that take a signal. */
  readonly signal: AbortSignal
  /** False, never throwing, once the run stopped waiting on this launch. */
  open(): boolean
  /** Throws AutomationLaunchWithdrawnError when the gate is closed. */
  check(): void
  /** The agent took the prompt: a step limit that runs out after this records this launch instead
   *  of failing the run, so optional lookups after acceptance never decide its outcome. */
  accept(launch: AutomationLaunch): void
  /** Suspends the step limit until the returned callback reports the wait is over. */
  waitingForMemory(sessionId: string): () => void
}

/** `stillWaiting` is read synchronously; a throw counts as no longer waiting. */
export function createAutomationLaunchGate(stillWaiting: () => boolean): AutomationLaunchGate & {
  withdraw(): void
  accepted(): AutomationLaunch | null
  memoryWait: Promise<string>
  memoryWaitOver: Promise<void>
} {
  const controller = new AbortController()
  let accepted: AutomationLaunch | null = null
  const memoryWait = Promise.withResolvers<string>()
  const memoryWaitOver = Promise.withResolvers<void>()
  const withdraw = (): void => {
    if (!controller.signal.aborted) {
      controller.abort(new AutomationLaunchWithdrawnError())
    }
  }
  const open = (): boolean => {
    if (controller.signal.aborted) {
      return false
    }
    let waiting = false
    try {
      waiting = stillWaiting()
    } catch {
      waiting = false
    }
    if (!waiting) {
      withdraw()
    }
    return waiting
  }
  return {
    signal: controller.signal,
    open,
    check: () => {
      if (!open()) {
        throw new AutomationLaunchWithdrawnError()
      }
    },
    withdraw,
    accept: (launch) => {
      accepted ??= launch
    },
    accepted: () => accepted,
    memoryWait: memoryWait.promise,
    memoryWaitOver: memoryWaitOver.promise,
    waitingForMemory: (sessionId) => {
      if (open()) {
        memoryWait.resolve(sessionId)
      }
      return () => memoryWaitOver.resolve()
    }
  }
}
