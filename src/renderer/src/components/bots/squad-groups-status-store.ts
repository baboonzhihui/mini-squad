// Every host's groups and how their work stands, read once for the manager page and its sidebar row.
import { useSyncExternalStore } from 'react'
import {
  SquadGroupsStatusResultSchema,
  type SquadGroupStatus
} from '../../../../shared/bots/squad-group-status'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { callBotRpc, forEachBotHost } from '@/lib/bot-hosts'
import { onBotsChanged } from '@/lib/bots-changed-window-event'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'

/** By group id; null when the host could not say, as an older or disconnected one can't. */
export type SquadHostStatuses = ReadonlyMap<string, SquadGroupStatus> | null

const REFRESH_MS = 60_000
/** Several items change in one write; one read covers them. */
const COALESCE_MS = 300

let statuses: ReadonlyMap<ExecutionHostId, SquadHostStatuses> = new Map()
const listeners = new Set<() => void>()
const reads = new Map<ExecutionHostId, number>()
const pending = new Map<ExecutionHostId, ReturnType<typeof setTimeout>>()
let stop: (() => void) | null = null

async function read(hostId: ExecutionHostId): Promise<void> {
  const turn = (reads.get(hostId) ?? 0) + 1
  reads.set(hostId, turn)
  const next = await callBotRpc<unknown>({ hostId }, 'squad.groups.status', {}).then(
    (result): SquadHostStatuses => {
      const parsed = SquadGroupsStatusResultSchema.safeParse(result)
      return parsed.success
        ? new Map(parsed.data.groups.map((group) => [group.groupId, group]))
        : null
    },
    () => null
  )
  // A slower earlier read never undoes a later one.
  if (reads.get(hostId) === turn) {
    statuses = new Map(statuses).set(hostId, next)
    listeners.forEach((listener) => listener())
  }
}

function readSoon(hostId: ExecutionHostId): void {
  if (!pending.has(hostId)) {
    pending.set(
      hostId,
      setTimeout(() => {
        pending.delete(hostId)
        void read(hostId)
      }, COALESCE_MS)
    )
  }
}

function watch(): () => void {
  const readAll = (): void => void forEachBotHost(({ hostId }) => read(hostId))
  const stopNotices = onBotsChanged(readSoon, undefined, { kinds: ['items', 'groups', 'bot'] })
  const stopInterval = installWindowVisibilityInterval({
    run: readAll,
    intervalMs: REFRESH_MS,
    slowWhileUnfocused: true
  })
  readAll()
  return () => {
    stopNotices()
    stopInterval()
    pending.forEach((timer) => clearTimeout(timer))
    pending.clear()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  stop ??= watch()
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      stop?.()
      stop = null
    }
  }
}

const subscribeToNothing = (): (() => void) => () => {}

/** While `enabled` is false nothing is read. */
export function useSquadHostStatuses(
  enabled: boolean
): ReadonlyMap<ExecutionHostId, SquadHostStatuses> {
  return useSyncExternalStore(enabled ? subscribe : subscribeToNothing, () => statuses)
}
