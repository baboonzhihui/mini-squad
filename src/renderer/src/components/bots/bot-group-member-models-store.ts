// Shares live group member option snapshots from BotGroupChat to the right-sidebar member list.
import { useEffect, useSyncExternalStore } from 'react'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import type { SessionOptionDescriptor } from '../../../../shared/native-chat/input/native-chat-session-options'

const entriesByGroup = new Map<string, Map<string, Bot['launch'] | undefined>>()
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) {
    listener()
  }
}

function readSelectValue(
  snapshot: readonly SessionOptionDescriptor[],
  ...ids: string[]
): string | undefined {
  const entry = snapshot.find((row) => ids.includes(row.id))
  if (!entry || entry.kind.type !== 'select') {
    return undefined
  }
  return (
    entry.kind.currentValue ||
    (entry.valueSource === 'reported' ? entry.kind.reportedValue : undefined) ||
    undefined
  )
}

export function launchFromOptionSnapshot(
  snapshot: readonly SessionOptionDescriptor[]
): Bot['launch'] | undefined {
  const model = readSelectValue(snapshot, 'model')
  const effort = readSelectValue(snapshot, 'effort', 'reasoningEffort')
  const fastEntry = snapshot.find((row) => row.id === 'fastMode')
  const fastMode =
    fastEntry?.kind.type === 'boolean' && fastEntry.kind.currentValue ? 'true' : undefined
  const options: Record<string, string> = {
    ...(effort ? { effort } : {}),
    ...(fastMode ? { fastMode } : {})
  }
  if (!model && Object.keys(options).length === 0) {
    return undefined
  }
  return {
    ...(model ? { model } : {}),
    ...(Object.keys(options).length > 0 ? { options } : {})
  }
}

function sameLaunch(a: Bot['launch'] | undefined, b: Bot['launch'] | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

export function setBotGroupMemberLaunches(
  groupId: string,
  next: ReadonlyMap<string, Bot['launch'] | undefined>
): void {
  const current = entriesByGroup.get(groupId)
  if (next.size === 0) {
    if (current) {
      entriesByGroup.delete(groupId)
      emit()
    }
    return
  }
  let changed = !current || current.size !== next.size
  if (!changed && current) {
    for (const [botId, launch] of next) {
      if (!current.has(botId) || !sameLaunch(current.get(botId), launch)) {
        changed = true
        break
      }
    }
  }
  if (!changed) {
    return
  }
  entriesByGroup.set(groupId, new Map(next))
  emit()
}

export function clearBotGroupMemberLaunches(groupId: string): void {
  if (entriesByGroup.delete(groupId)) {
    emit()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useBotGroupMemberLaunch(
  groupId: string | undefined,
  botId: string
): Bot['launch'] | undefined {
  return useSyncExternalStore(
    subscribe,
    () => (groupId ? entriesByGroup.get(groupId)?.get(botId) : undefined),
    () => undefined
  )
}

export function usePublishBotGroupMemberLaunches(
  group: Pick<BotGroup, 'id' | 'members'> | undefined,
  threadId: string | undefined,
  sessions: ReadonlyMap<string, { optionSnapshot: readonly SessionOptionDescriptor[] }>
): void {
  useEffect(() => {
    if (!group || threadId) {
      return
    }
    const next = new Map<string, Bot['launch'] | undefined>()
    for (const member of group.members) {
      const snapshot = sessions.get(member.sessionId)?.optionSnapshot
      if (snapshot && snapshot.length > 0) {
        next.set(member.botId, launchFromOptionSnapshot(snapshot))
      }
    }
    setBotGroupMemberLaunches(group.id, next)
  }, [group, threadId, sessions])
  useEffect(() => {
    if (!group?.id || threadId) {
      return
    }
    const id = group.id
    return () => clearBotGroupMemberLaunches(id)
  }, [group?.id, threadId])
}
