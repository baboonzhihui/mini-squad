import { useEffect, useRef, useState } from 'react'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { BOTS_GROUP_USAGE_TASKS_RUNTIME_CAPABILITY } from '../../../../../shared/bot-runtime-capabilities'
import type { BotGroup } from '../../../../../shared/bots/bot-group'
import {
  botUsageRangeStart,
  type BotGroupUsageQuery,
  type BotGroupUsageReport,
  type BotUsageRange
} from '../../../../../shared/bots/bot-group-usage'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeEnvironmentSupportsCapability } from '@/runtime/rpc/compatibility/runtime-capability-proof'
import { useAppStore } from '@/store'

/** Reading long chats takes a while on a slow disk. */
const READ_TIMEOUT_MS = 3 * 60_000

export type GroupUsageFilter = {
  range: BotUsageRange
  groupId: string | null
  /** Null is the group's first conversation; absent, all of them. */
  threadId?: string | null
}

type Read = { groups: BotGroup[]; report: BotGroupUsageReport; at: number }

async function readGroupUsage(
  host: RuntimeClientTarget,
  { range, groupId, threadId }: GroupUsageFilter
): Promise<Read | 'too-old'> {
  if (
    host.kind === 'environment' &&
    !(await runtimeEnvironmentSupportsCapability(
      host.environmentId,
      BOTS_GROUP_USAGE_TASKS_RUNTIME_CAPABILITY
    ))
  ) {
    return 'too-old'
  }
  const query: BotGroupUsageQuery = {
    since: botUsageRangeStart(range),
    ...(groupId ? { groupId } : {}),
    ...(groupId && threadId !== undefined ? { threadId } : {})
  }
  const [{ groups }, report] = await Promise.all([
    callRuntimeRpc<{ groups: BotGroup[] }>(host, 'bots.groups.list'),
    callRuntimeRpc<BotGroupUsageReport>(host, 'bots.groups.usage', query, {
      timeoutMs: READ_TIMEOUT_MS
    })
  ])
  return { groups, report, at: Date.now() }
}

/** The shown host's group usage for `filter`; the last numbers stay up while new ones are read. */
export function useBotGroupUsage(filter: GroupUsageFilter) {
  const host = useAppStore((state) => state.statsHost)
  const [read, setRead] = useState<Read | null>(null)
  const [tooOld, setTooOld] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [reading, setReading] = useState(true)
  const [asked, setAsked] = useState(0)
  const newest = useRef(0)
  const { range, groupId, threadId } = filter
  useEffect(() => {
    const token = ++newest.current
    setReading(true)
    readGroupUsage(host, { range, groupId, ...(threadId === undefined ? {} : { threadId }) })
      .then(
        (result) => {
          if (token === newest.current) {
            setTooOld(result === 'too-old')
            setRead(result === 'too-old' ? null : result)
            setFailure(null)
          }
        },
        (error: unknown) => {
          if (token === newest.current) {
            setFailure(error instanceof Error ? error.message : String(error))
          }
        }
      )
      .finally(() => {
        if (token === newest.current) {
          setReading(false)
        }
      })
    return () => {
      newest.current += 1
    }
  }, [host, range, groupId, threadId, asked])
  return { ...read, tooOld, failure, reading, refresh: () => setAsked((count) => count + 1) }
}
