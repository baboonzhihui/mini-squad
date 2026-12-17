import type { BotAgent } from '../../../../shared/bot-types'
import {
  subscribeSquadManagerSend,
  type SquadManagerHistoryMessage
} from './squad-manager-contract'
import { squadManagerErrorCode, squadManagerErrorMessage } from './squad-manager-errors'

/** Subscribes to one `squad.manager.send` stream, settling at most once. */
export async function streamSquadManagerSend({
  text,
  agent,
  isCurrent,
  onAgent,
  onProgress,
  onDone,
  onError,
  onClose
}: {
  text: string
  agent: BotAgent | null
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
    return await subscribeSquadManagerSend(
      { text, ...(agent ? { agent } : {}) },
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
