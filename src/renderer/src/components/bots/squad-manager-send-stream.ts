import type { BotAgent } from '../../../../shared/bot-types'
import type { BotLaunch } from '../../../../shared/bots/bot-launch'
import type { SquadManagerHistoryMessage } from '../../../../shared/bots/squad-manager'
import type { SquadManagerPrompt } from './squad-manager-chat-session'
import { subscribeSquadManagerTurn } from './squad-manager-contract'
import { squadManagerErrorCode, squadManagerErrorMessage } from './squad-manager-errors'

/** Subscribes to one manager turn, settling at most once; a null `prompt` follows the one under way. */
export async function streamSquadManagerTurn({
  prompt,
  agent,
  launch,
  isCurrent,
  onAgent,
  onSession,
  onProgress,
  onDone,
  onError,
  onClose
}: {
  prompt: SquadManagerPrompt | null
  agent: BotAgent | null
  launch?: BotLaunch | null
  isCurrent: () => boolean
  onAgent: (agent: BotAgent) => void
  /** The engine session that answers, which a first message or a renewal opens. */
  onSession: (sessionId: string) => void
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
      prompt === null
        ? null
        : {
            text: prompt.text,
            ...(prompt.images?.length ? { images: prompt.images.map(({ path }) => path) } : {}),
            ...(agent ? { agent } : {}),
            ...(launch !== undefined ? { launch } : {})
          },
      {
        onFrame: (frame) => {
          if (!isCurrent()) {
            return
          }
          if (frame.type === 'start') {
            onSession(frame.sessionId)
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
  prompt,
  agent,
  launch,
  token,
  streamTokenRef,
  activeStreamRef,
  sendingRef,
  mountedRef,
  onAgent,
  onSession,
  onProgress,
  onFinish,
  onDone,
  onError,
  onClose
}: {
  prompt: SquadManagerPrompt | null
  agent: BotAgent | null
  launch?: BotLaunch | null
  token: number
  streamTokenRef: { current: number }
  activeStreamRef: { current: { unsubscribe: () => void } | null }
  sendingRef: { current: boolean }
  mountedRef: { current: boolean }
  onAgent: (agent: BotAgent) => void
  onSession: (sessionId: string) => void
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
    prompt,
    agent,
    launch,
    isCurrent: () => mountedRef.current && token === streamTokenRef.current,
    onAgent,
    onSession,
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
