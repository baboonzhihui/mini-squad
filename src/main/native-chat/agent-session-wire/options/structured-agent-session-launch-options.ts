// Apply bot-level launch options to existing structured sessions using native chat's option path.
import type { AtRestAgentSessionOptionsReplacement } from '../../../runtime/agent-session/records/agent-session-record-options'
import type { StructuredAgentSessionMutationContext } from '../operations/structured-agent-session-mutation-context'
import { hostStructuredAgentSessionCurrentWork } from '../observations/structured-agent-session-host-current-work'
import { readHostStructuredAgentSessionWork } from '../observations/structured-agent-session-read-work'
import { confirmIdleStructuredAgentSessionOption } from './structured-agent-session-idle-option'
import {
  computeNextLaunchOptions,
  mergePendingLaunchEdit,
  type LaunchOptionsEdit
} from './structured-agent-session-next-launch-options'
import {
  beginChildResetUpdate,
  childResetKeys,
  pruneResolvedKeys,
  readPreClearMessageIds,
  recordPreClearMessageIds,
  sessionClearedOptions
} from './structured-agent-session-launch-reset'

const pendingSync = new Map<string, { syncId: number; input: LaunchOptionsInput }>()
let nextSyncId = 0
type LaunchOptionsContext = StructuredAgentSessionMutationContext & {
  publishRecordNotes: (sessionId: string) => void
}
type LaunchOptionsInput = LaunchOptionsEdit & {
  provider: string
}

const warnSync = (
  ctx: LaunchOptionsContext,
  msg: string,
  id: string,
  error: unknown,
  scope = 'bot-launch-sync'
) => ctx.deps.logger.warn(msg, { scope, sessionId: id, error })
const readEligibleRecord = (
  store: LaunchOptionsContext['deps']['store'],
  id: string,
  provider: string
) =>
  store.deletedChats.hasSession(id) || store.isSessionUnreadable(id)
    ? null
    : ((r) => (r?.provider === provider ? r : null))(store.getRecord(id))

async function applySingleLaunchOptions(
  context: LaunchOptionsContext,
  sessionId: string,
  input: LaunchOptionsInput,
  syncId = (nextSyncId += 1),
  attempt = 0
): Promise<boolean> {
  if (attempt === 0) {
    // Carry a superseded sync's baseline so unpinned keys and group editedKeys are not dropped.
    const older = pendingSync.get(sessionId)?.input
    if (older) {
      input = { provider: input.provider, ...mergePendingLaunchEdit(older, input) }
    }
    pendingSync.set(sessionId, { syncId, input })
  }
  let deferred = false
  try {
    return await context.serialize(sessionId, async () => {
      if (pendingSync.get(sessionId)?.syncId !== syncId) {
        return false
      }
      const flight = context.startFlights.get(sessionId)
      if (flight) {
        if (attempt < 3) {
          deferred = true
          // Never hold bots.update on a slow/hung start; re-apply once the flight settles.
          const retry = flight.outcome
            .catch(() => {})
            .then(() =>
              pendingSync.get(sessionId)?.syncId === syncId
                ? applySingleLaunchOptions(context, sessionId, input, syncId, attempt + 1)
                : false
            )
            .catch((e: unknown) => warnSync(context, 'deferred launch sync failed', sessionId, e))
          context.trackProviderOperation?.(retry)
        } else {
          warnSync(context, 'launch sync dropped after max retries', sessionId, 'start-flight-busy')
        }
        return false
      }
      const { store, adapter, agents, logger } = context.deps
      const raw = readEligibleRecord(store, sessionId, input.provider)
      const atRest = raw?.lease.claimStatus === 'released' && raw.lease.ownerProcess === null
      const record = raw && (atRest || raw.lease.claimStatus === 'live') ? raw : null
      const def = record ? agents.definition(record.provider) : undefined
      const previous = record?.options ?? {}
      const previousPicked = record?.pickedOptionKeys
      const computed =
        record && def
          ? computeNextLaunchOptions(previous, record.provider, def, input, previousPicked)
          : null
      if (!record || !computed) {
        return false
      }
      const { nextOptions, clearedKeys, fastHandledInPlace, pickedOptionKeys } = computed
      const fence = record.lease.runtimeFence
      const session = context.sessions.get(sessionId)
      const preClearIds =
        session && clearedKeys.length > 0 ? await readPreClearMessageIds(session) : null
      // Mark live child before store write so delayed options-reported cannot re-seed cleared keys.
      const rollbackChild = beginChildResetUpdate(
        session?.child,
        nextOptions,
        clearedKeys,
        fastHandledInPlace
      )
      const persist = (options: Record<string, string>, picked?: readonly string[] | null) =>
        store.replaceSessionOptions({
          sessionId,
          fence,
          options,
          ...(picked !== undefined ? { pickedOptionKeys: picked } : {}),
          now: context.now()
        })
      try {
        await persist(nextOptions, pickedOptionKeys)
      } catch (error) {
        rollbackChild?.()
        throw error
      }
      if (session) {
        const modelChanged = Boolean(nextOptions.model && nextOptions.model !== previous.model)
        if (modelChanged) {
          adapter.noteModelPick?.({ sessionId, fence })
        }
        const existing = sessionClearedOptions.get(session)
        if (existing && pruneResolvedKeys(existing.keys, nextOptions, fastHandledInPlace)) {
          sessionClearedOptions.delete(session)
        }
        if (preClearIds) {
          recordPreClearMessageIds(session, clearedKeys, preClearIds)
        }
        const nextModel = modelChanged ? nextOptions.model : undefined
        const child = session.child
        if (
          nextModel &&
          child?.phase === 'ready' &&
          !child.close &&
          child.fence === fence &&
          !childResetKeys.get(child)?.size &&
          adapter.canSetOptionWhileIdle?.({ sessionId, fence, key: 'model', value: nextModel }) ===
            true
        ) {
          const wh = { store, sessions: context.sessions }
          const confirming = confirmIdleStructuredAgentSessionOption(
            context,
            {
              sessionId,
              journal: session.journal,
              fence,
              currentWork: () => hostStructuredAgentSessionCurrentWork(wh, sessionId),
              readWork: (op) => readHostStructuredAgentSessionWork(wh, sessionId, op),
              adapter,
              agents,
              agent: record.provider,
              logger,
              persistedOptions: nextOptions,
              persistOptions: (options) => persist(options).then(() => undefined),
              resolvedBy: 'bot-launch-sync',
              publish: () => context.publish(sessionId, session.journal),
              now: context.now
            },
            { key: 'model', value: nextModel }
          )
          context.trackProviderOperation?.(confirming)
          void confirming.catch((e) =>
            warnSync(context, 'idle session metadata confirm failed', sessionId, e, 'idle-option')
          )
        }
        context.publish(sessionId, session.journal)
      }
      context.publishRecordNotes(sessionId)
      return true
    })
  } finally {
    if (!deferred && pendingSync.get(sessionId)?.syncId === syncId) {
      pendingSync.delete(sessionId)
    }
  }
}

// Batches at-rest records into one store commit; serializes loaded sessions individually.
export async function applyStructuredAgentSessionLaunchOptionsBatch(
  context: LaunchOptionsContext,
  sessionIds: readonly string[],
  input: LaunchOptionsInput
): Promise<void> {
  const { store, agents } = context.deps
  const def = agents.definition(input.provider)
  if (!def || sessionIds.length === 0) {
    return
  }
  const now = context.now()
  const liveIds: string[] = []
  const atRestBatch: AtRestAgentSessionOptionsReplacement[] = []
  const atRestCleared = new Map<string, string[]>()
  for (const sessionId of sessionIds) {
    if (
      context.sessions.has(sessionId) ||
      context.startFlights.get(sessionId) ||
      pendingSync.has(sessionId)
    ) {
      liveIds.push(sessionId)
      continue
    }
    const record = readEligibleRecord(store, sessionId, input.provider)
    if (!record) {
      continue
    }
    if (record.lease.claimStatus !== 'released' || record.lease.ownerProcess !== null) {
      // Mid-attach/reserve or live: serialize so the update runs once the lease settles.
      liveIds.push(sessionId)
      continue
    }
    const previous = record.options ?? {}
    const previousPicked = record.pickedOptionKeys
    const computed = computeNextLaunchOptions(previous, record.provider, def, input, previousPicked)
    if (computed) {
      atRestBatch.push({
        sessionId,
        fence: record.lease.runtimeFence,
        expectedUpdatedAt: record.updatedAt,
        expectedOptions: previous,
        ...(input.editedKeys ? { expectedPickedOptionKeys: previousPicked ?? [] } : {}),
        options: computed.nextOptions,
        ...(computed.pickedOptionKeys !== undefined
          ? { pickedOptionKeys: computed.pickedOptionKeys }
          : {}),
        now
      })
      if (computed.clearedKeys.length > 0) {
        atRestCleared.set(sessionId, computed.clearedKeys)
      }
    }
  }
  if (atRestBatch.length > 0) {
    try {
      const updated = new Set(await store.replaceAtRestOptions(atRestBatch))
      for (const id of updated) {
        const cleared = atRestCleared.get(id)
        if (cleared && context.sessions.has(id)) {
          await context
            .serialize(id, async () => {
              const cur = context.sessions.get(id)
              if (cur) {
                recordPreClearMessageIds(cur, cleared, await readPreClearMessageIds(cur))
              }
            })
            .catch((e: unknown) => warnSync(context, 'recording pre-clear messages failed', id, e))
        }
        context.publishRecordNotes(id)
      }
      liveIds.push(...atRestBatch.filter((e) => !updated.has(e.sessionId)).map((e) => e.sessionId))
    } catch (e: unknown) {
      warnSync(context, 'at-rest launch batch failed', atRestBatch[0]!.sessionId, e)
    }
  }
  for (let i = 0; i < liveIds.length; i += 8) {
    await Promise.all(
      liveIds
        .slice(i, i + 8)
        .map((id) =>
          applySingleLaunchOptions(context, id, input).catch((e: unknown) =>
            warnSync(context, 'applying bot launch options failed', id, e)
          )
        )
    )
  }
}
