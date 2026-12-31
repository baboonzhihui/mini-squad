import * as z from 'zod'
import { BOT_AGENTS, BotNameSchema } from '../bot-types'
import { BotAvatarColorSchema } from './bot-avatar-color'
import { BotStoredOutfitSchema } from './bot-avatar-outfit'
import { BotGroupCodeSchema } from './bot-group-code'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { sliceAtCodeUnitLimit } from '../text/surrogate-safe-text-slice'

// Read back through readBotFailure, which drops a code this build doesn't know.
export const StoredBotFailureSchema = lazyZodSchema(() =>
  z
    .object({
      code: z.string(),
      params: z.record(z.string(), z.union([z.string(), z.number()])).optional()
    })
    .optional()
    .catch(undefined)
)

export const BotGroupReplyMode = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('bot'), botId: z.string().min(1) }),
    z.object({ kind: z.literal('all') }),
    z.object({ kind: z.literal('mentions') })
  ])
)

/** A member's lifetime is its session: a bot that rejoins gets a new one. */
export const BotGroupMemberSchema = lazyZodSchema(() =>
  z.object({
    botId: z.string().min(1),
    sessionId: z.string().min(1),
    stoppedThroughSequence: z.number().int().nonnegative().optional()
  })
)

/** A bot on a paired computer in a room hosted here: it has no session here. It is asked as the
 *  owner's own question by mail, and its answer comes back by mail. Name and look as when it joined. */
export const BotGroupRemoteMemberSchema = lazyZodSchema(() =>
  z.object({
    environmentId: z.string().min(1),
    botId: z.string().min(1),
    /** Its Home Chat when it joined: questions go to that chat, so a renamed or deleted bot is never
     *  replaced by another bot of the same name. */
    chatSessionId: z.string().min(1),
    /** The paired computer's name when the bot joined. */
    computer: z.string().min(1),
    /** The room's newest post when it joined: earlier history is what it may be shown on joining. */
    joinedAfter: z.number().int().nonnegative(),
    name: BotNameSchema,
    avatar: z.string().nullable(),
    avatarColor: BotAvatarColorSchema.nullable().optional().catch(undefined),
    avatarOutfit: BotStoredOutfitSchema.nullable().optional().catch(undefined),
    agent: z.enum(BOT_AGENTS)
  })
)

/** Bots on paired computers, as the desktop listed them for a create or edit. */
export const BotGroupRemoteBotsSchema = lazyZodSchema(() =>
  z.array(BotGroupRemoteMemberSchema.omit({ computer: true, joinedAfter: true })).max(31)
)

/** Sessions of members that left a room: its history still opens there; they grant no access. */
const FormerSessionIds = lazyZodSchema(() => z.array(z.string().min(1)).optional())

const BOT_GROUP_THREAD_TITLE_MAX_LENGTH = 80

/** A thread title cut to its cap, never through an emoji. */
export function cutBotGroupThreadTitle(title: string): string {
  return sliceAtCodeUnitLimit(title, BOT_GROUP_THREAD_TITLE_MAX_LENGTH)
}

const THREAD_TITLE_WIDTH = 40

/** A thread's name from its first post: its first sentence, at most about 20 Chinese characters. */
export function botGroupThreadTitleOf(text: string): string {
  const line = text.split(/\r?\n/).find((entry) => /[\p{L}\p{N}]/u.test(entry)) ?? text
  const plain = line
    .replace(/^[\s#>*+-]+/, '')
    .replace(/^(?:@\S+\s+)+/u, '')
    .replace(/\s+/g, ' ')
    .trim()
  const sentence = /^.+?(?=[。！？；;!?]|[.:：](?:\s|$))/u.exec(plain)?.[0] ?? plain
  let width = 0
  let title = ''
  for (const char of sentence || line.trim()) {
    width += /[\u1100-\uffef]/u.test(char) || char.length > 1 ? 2 : 1
    if (width > THREAD_TITLE_WIDTH) {
      // A whole clause reads better than a cut one.
      const clause = /^.{6,}(?=[，、,])/u.exec(title)?.[0]
      return clause ?? `${title.trimEnd()}…`
    }
    title += char
  }
  return title
}

/** A thread's name given by hand: on one line and cut as its first post's name is, never empty.
 *  Bounded before the collapse so a huge title costs no more than a long one. */
export const BotGroupThreadName = lazyZodSchema(() =>
  z
    .string()
    .transform((title) =>
      cutBotGroupThreadTitle(
        sliceAtCodeUnitLimit(title, 4 * BOT_GROUP_THREAD_TITLE_MAX_LENGTH)
          .replace(/\s+/g, ' ')
          .trim()
      ).trimEnd()
    )
    .pipe(z.string().min(1, 'Missing thread name'))
)

/** Another room in the group, opened from its tab's + menu: every member on a fresh session. */
export const BotGroupThreadSchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1),
    createdAt: z.number(),
    members: z.array(BotGroupMemberSchema),
    formerSessionIds: FormerSessionIds,
    /** Its first post cut to a line, or the name its owner gave it; names its tab. */
    title: z.string().max(BOT_GROUP_THREAD_TITLE_MAX_LENGTH).optional()
  })
)

/** The room's newest post, for the sidebar row's preview; `authorName` is null for the owner. */
export const BotGroupLatestSchema = lazyZodSchema(() =>
  z.object({
    authorName: z.string().nullable(),
    text: z.string().max(500),
    at: z.number()
  })
)

export const BotGroupSchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1),
    name: BotNameSchema,
    /** Its owner gave no name: the first work asked of it names it. */
    autoName: z.literal(true).optional().catch(undefined),
    hostId: z.literal('local'),
    revision: z.number().int().positive(),
    /** Its hidden home, `~/.orca/bots/<folder>`, which holds the room tab as a bot's home holds its chat. */
    folder: z.string().min(1),
    folderWorkspaceId: z.string().min(1),
    /** The Project this room works in (`Project.id`); absent for an unbound folder room. An empty
     *  string is the stored cleared marker, read back as absent. */
    projectId: z.string().min(1).optional().catch(undefined),
    /** The GitHub issue or pull request the group was made for; its header links there. */
    sourceUrl: z.string().min(1).max(2048).optional().catch(undefined),
    createdAt: z.number(),
    /** When the group was archived; absent (or null cleared marker) for active groups. */
    archivedAt: z.number().finite().positive().optional().catch(undefined),
    /** When true, automatic archive and delete skip this group. */
    keepFromCleanup: z.boolean().optional().catch(undefined),
    /** Last meaningful group activity (message, bot turn start/end, linked item change). */
    lastActivityAt: z.number().finite().positive().optional().catch(undefined),
    /** Timer reset timestamp set by upgrade migration, restore, or unkeep. */
    archiveTimerResetAt: z.number().finite().positive().optional().catch(undefined),
    /** The original room's members; each thread holds its own sessions for the same bots. */
    members: z.array(BotGroupMemberSchema),
    /** Bots on paired computers, asked in every room of the group. An older or unreadable list is
     *  dropped, never the group. */
    remoteMembers: z.array(BotGroupRemoteMemberSchema).optional().catch(undefined),
    formerSessionIds: FormerSessionIds,
    threads: z.array(BotGroupThreadSchema).optional(),
    replyMode: BotGroupReplyMode,
    /** Listed beside the record, never in it: its place in the sidebar, set by a drag. */
    sidebarOrder: z.number().int().nonnegative().optional(),
    /** Listed beside the record, never in it. Older hosts list neither. */
    latest: BotGroupLatestSchema.optional(),
    /** Listed beside the record, never in it: which code the group works in. */
    code: BotGroupCodeSchema.optional().catch(undefined)
  })
)

/** The human request a peer request serves, and the two member sessions it runs between. */
export const BotGroupPeerScopeSchema = lazyZodSchema(() =>
  z.object({
    id: z.string(),
    rootRequestId: z.string(),
    rootSequence: z.number().int().positive(),
    sourceSessionId: z.string(),
    targetSessionId: z.string()
  })
)

/** A group saved before groups had homes: its room hung on a spare bot session. Read only to migrate. */
export const LegacyBotGroupSchema = lazyZodSchema(() =>
  BotGroupSchema.omit({
    folder: true,
    folderWorkspaceId: true,
    sidebarOrder: true,
    latest: true
  }).extend({ anchorSessionId: z.string().min(1) })
)

export type BotGroupReplyMode = z.infer<typeof BotGroupReplyMode>
export type BotGroupMember = z.infer<typeof BotGroupMemberSchema>
export type BotGroupRemoteMember = z.infer<typeof BotGroupRemoteMemberSchema>
export type BotGroupThread = z.infer<typeof BotGroupThreadSchema>
export type BotGroup = z.infer<typeof BotGroupSchema>
export type BotGroupLatest = z.infer<typeof BotGroupLatestSchema>
export type BotGroupPeerScope = z.infer<typeof BotGroupPeerScopeSchema>
export type LegacyBotGroup = z.infer<typeof LegacyBotGroupSchema>
