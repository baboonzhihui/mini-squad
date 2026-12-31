// The task Send to bot is open for. The flow is mounted once, outside the task's row, so a list refresh
// never closes it.
import { useSyncExternalStore } from 'react'
import type { GitHubWorkItem } from '../../../../../shared/github/work-items/work-item-types'

/** `title` is shown in the picker only: the bot reads the task itself from its link. */
export type BotTask = Pick<GitHubWorkItem, 'url' | 'number' | 'title' | 'type'>
/** `key` remounts the flow when the same task is sent again. */
export type SendTaskToBotRequest = { task: BotTask; key: number }

let request: SendTaskToBotRequest | null = null
let opened = 0
const listeners = new Set<() => void>()

function publish(next: SendTaskToBotRequest | null): void {
  request = next
  for (const listener of listeners) {
    listener()
  }
}

export function openSendTaskToBot(task: BotTask): void {
  opened += 1
  publish({ task, key: opened })
}

export function closeSendTaskToBot(): void {
  publish(null)
}

export function useSendTaskToBotRequest(): SendTaskToBotRequest | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => request
  )
}
