import { botGroupTurnReplyText, type BotGroup } from '../../shared/bots/bot-group'
import { sliceAtCodeUnitLimit } from '../../shared/text/surrogate-safe-text-slice'
import {
  readSidecarSnapshot,
  sidecarSnapshotFile,
  withSidecarSnapshotQueue,
  writeSidecarSnapshot
} from '../filesystem/sidecar-snapshot-file'
import type { BotGroupStore } from './bot-group-store'

const DELETED_GROUPS_FILE_NAME = 'orca-deleted-bot-groups.json'
const DELETED_GROUPS_VERSION = 1
const DELETED_GROUPS_LIMIT = 200
const CONCLUSION_MAX_LENGTH = 500

export type DeletedBotGroupRecord = {
  id: string
  name: string
  deletedAt: number
  conclusion: string | null
  /** Where its merged code went, and the branch's last commit, to find it again. */
  code?: { branch: string; target: string; commit: string }
}

type PersistedDeletedBotGroups = {
  version: number
  records: DeletedBotGroupRecord[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isDeletedBotGroupRecord(value: unknown): value is DeletedBotGroupRecord {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.deletedAt === 'number' &&
    Number.isFinite(value.deletedAt) &&
    (value.conclusion === null || typeof value.conclusion === 'string')
  )
}

function parseRecords(parsed: unknown): DeletedBotGroupRecord[] {
  if (
    !isRecord(parsed) ||
    parsed.version !== DELETED_GROUPS_VERSION ||
    !Array.isArray(parsed.records)
  ) {
    return []
  }
  return parsed.records.filter(isDeletedBotGroupRecord)
}

function normalizeConclusion(text: string | null | undefined): string | null {
  if (!text) {
    return null
  }
  const normalized = text.replace(/\s+/g, ' ').trim()
  return normalized ? sliceAtCodeUnitLimit(normalized, CONCLUSION_MAX_LENGTH) : null
}

export function deletedBotGroupsFile(directory: string): string {
  return sidecarSnapshotFile(directory, DELETED_GROUPS_FILE_NAME)
}

/** Prefers the newest finished bot reply in the main room, falling back to `group.latest.text`. */
export function extractBotGroupConclusion(
  store: Pick<BotGroupStore, 'roomMessages' | 'listing'>,
  group: Pick<BotGroup, 'id'>
): string | null {
  const messages = store.roomMessages(group.id, undefined, 40)
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const turns = messages[i]?.turns ?? []
    for (let j = turns.length - 1; j >= 0; j -= 1) {
      const turn = turns[j]
      const reply = normalizeConclusion(botGroupTurnReplyText(turn?.reply, turn?.answer))
      if (reply) {
        return reply
      }
    }
  }
  const latest = store.listing().find((entry) => entry.id === group.id)?.latest?.text
  return normalizeConclusion(latest)
}

/** Newest first; a missing or unreadable file returns an empty list. */
export async function readDeletedBotGroupRecords(
  directory: string
): Promise<DeletedBotGroupRecord[]> {
  const file = deletedBotGroupsFile(directory)
  return withSidecarSnapshotQueue(file, async () => parseRecords(await readSidecarSnapshot(file)))
}

export async function appendDeletedBotGroupRecord(
  directory: string,
  record: DeletedBotGroupRecord
): Promise<void> {
  const file = deletedBotGroupsFile(directory)
  await withSidecarSnapshotQueue(file, async () => {
    const records = [record, ...parseRecords(await readSidecarSnapshot(file))].slice(
      0,
      DELETED_GROUPS_LIMIT
    )
    await writeSidecarSnapshot(file, {
      version: DELETED_GROUPS_VERSION,
      records
    } satisfies PersistedDeletedBotGroups)
  })
}
