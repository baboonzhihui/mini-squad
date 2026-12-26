import type { BotAgent } from '../../../../shared/bot-types'
import type { BotLaunch } from '../../../../shared/bots/bot-launch'
import type { SquadManagerHistoryMessage } from '../../../../shared/bots/squad-manager'
import { subscribeSquadManagerTurn } from './squad-manager-contract'
import { squadManagerErrorCode, squadManagerErrorMessage } from './squad-manager-errors'

/** Subscribes to one manager turn, settling at most once; a null `text` follows the one under way. */
export async function streamSquadManagerTurn({
  text,
  agent,
  launch,
  isCurrent,
  onAgent,
  onProgress,
  onDone,
  onError,
  onClose
}: {
  text: string | null
  agent: BotAgent | null
  launch?: BotLaunch | null
  isCurrent: () => boolean
  onAgent: (agent: BotAgent) => void
  onProgress: (text: string) => void
  onDone: (message: SquadManagerHistoryMessage) => void
  onError: (code: string | null, message: string) => void
  onClose: () => void
}): Promise<{ unsubscribe: () => void } | null> {
  let settled = false
  const settle = (fn: () => void): void => {
    if (settled) {
      return
    }
    settled = true
    fn()
  }
  try {
    return await subscribeSquadManagerTurn(
      text === null
        ? null
        : {
            text,
            ...(agent ? { agent } : {}),
            ...(launch !== undefined ? { launch } : {})
          },
      {
        onFrame: (frame) => {
          if (!isCurrent()) {
            return
          }
          if (frame.type === 'start') {
            if (frame.agent) {
              onAgent(frame.agent)
            }
            return
          }
          if (frame.type === 'progress') {
            onProgress(frame.text)
            return
          }
          if (frame.type === 'done') {
            settle(() => {
              if (frame.agent) {
                onAgent(frame.agent)
              }
              onDone(frame.message)
            })
            return
          }
          if (frame.type === 'error') {
            settle(() => onError(frame.code, frame.message))
          }
        },
        onError: (error) => {
          if (!isCurrent()) {
            return
          }
          settle(() => onError(squadManagerErrorCode(error), squadManagerErrorMessage(error)))
        },
        onClose: () => {
          if (!isCurrent()) {
            return
          }
          settle(onClose)
        }
      }
    )
  } catch (error) {
    if (isCurrent()) {
      settle(() => onError(squadManagerErrorCode(error), squadManagerErrorMessage(error)))
    }
    return null
  }
}

export async function connectSquadManagerStream({
  text,
  agent,
  launch,
  token,
  streamTokenRef,
  activeStreamRef,
  sendingRef,
  mountedRef,
  onAgent,
  onProgress,
  onFinish,
  onDone,
  onError,
  onClose
}: {
  text: string | null
  agent: BotAgent | null
  launch?: BotLaunch | null
  token: number
  streamTokenRef: { current: number }
  activeStreamRef: { current: { unsubscribe: () => void } | null }
  sendingRef: { current: boolean }
  mountedRef: { current: boolean }
  onAgent: (agent: BotAgent) => void
  onProgress: (text: string) => void
  onFinish: () => void
  onDone: (message: SquadManagerHistoryMessage) => void
  onError: (code: string | null, message: string) => void
  onClose: () => void
}): Promise<void> {
  let closed = false
  const finish = (): void => {
    closed = true
    activeStreamRef.current = null
    if (token === streamTokenRef.current) {
      sendingRef.current = false
      onFinish()
    }
  }
  const subscription = await streamSquadManagerTurn({
    text,
    agent,
    launch,
    isCurrent: () => mountedRef.current && token === streamTokenRef.current,
    onAgent,
    onProgress,
    onDone: (message) => {
      finish()
      onDone(message)
    },
    onError: (code, message) => {
      finish()
      onError(code, message)
    },
    onClose: () => {
      finish()
      onClose()
    }
  })
  if (!subscription) {
    return
  }
  if (closed || !mountedRef.current || token !== streamTokenRef.current) {
    subscription.unsubscribe()
    return
  }
  activeStreamRef.current = subscription
}
