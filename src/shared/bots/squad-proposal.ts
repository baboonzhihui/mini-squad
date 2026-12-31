// The manager's proposed group: bots it already has, and new ones for what is missing.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BOT_GROUP_NAME_MAX_LENGTH } from './bot-group-pick'
import { BOT_AGENTS } from '../bot-types'
import { singleLine, SQUAD_BOT_LIMITS, SquadBotDefinitionSchema } from './squad-bot-definition'
import { SquadModelIssueSchema } from './squad-model-names'

export const SQUAD_PROPOSAL_FENCE = 'squad-proposal'
export const SQUAD_PROPOSAL_VERSION = 2
export const SQUAD_PROPOSAL_MIN_MEMBERS = 2
export const SQUAD_PROPOSAL_MAX_MEMBERS = 12

export const SquadProposalIdSchema = lazyZodSchema(() =>
  z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,79}$/, 'proposalId 需为 3-80 位字母、数字、下划线或连字符')
)

const memberFields = () => ({
  key: z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/, '成员 key 需为字母、数字、下划线或连字符'),
  /** Why this bot, in one line. */
  reason: singleLine(200).optional()
})

export const SquadProposalMemberSchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('existing'),
      ...memberFields(),
      botId: z.string().trim().min(1).max(128),
      /** What the bot moves to once the owner confirms, in its other groups too. */
      agent: z.enum(BOT_AGENTS).optional(),
      /** null: the engine's own default. */
      model: singleLine(SQUAD_BOT_LIMITS.model).nullable().optional(),
      modelIssue: SquadModelIssueSchema.optional()
    }),
    z.object({
      kind: z.literal('new'),
      ...memberFields(),
      bot: SquadBotDefinitionSchema,
      modelIssue: SquadModelIssueSchema.optional()
    })
  ])
)

function repeated(values: readonly string[]): number[] {
  const seen = new Set<string>()
  return values.flatMap((value, index) => {
    const key = value.toLocaleLowerCase()
    const again = seen.has(key)
    seen.add(key)
    return again ? [index] : []
  })
}

export const SquadProposalSchema = lazyZodSchema(() =>
  z
    .object({
      version: z.literal(SQUAD_PROPOSAL_VERSION),
      proposalId: SquadProposalIdSchema,
      groupName: singleLine(BOT_GROUP_NAME_MAX_LENGTH),
      projectId: z.string().trim().min(1).max(256),
      summary: z.string().trim().max(2000).optional(),
      /** What the owner wants done, for the new room's message box. */
      request: z.string().trim().max(4000).optional(),
      /** The GitHub issue or pull request the group is for. */
      sourceUrl: z.string().max(2048).optional().catch(undefined),
      /** The member who answers posts that name nobody. */
      leadKey: z.string().max(64).optional(),
      members: z
        .array(SquadProposalMemberSchema)
        .min(SQUAD_PROPOSAL_MIN_MEMBERS, `一个群至少要 ${SQUAD_PROPOSAL_MIN_MEMBERS} 个 Bot`)
        .max(SQUAD_PROPOSAL_MAX_MEMBERS, `一个群最多 ${SQUAD_PROPOSAL_MAX_MEMBERS} 个 Bot`)
    })
    .superRefine(({ members }, ctx) => {
      const issue = (index: number, message: string) =>
        ctx.addIssue({ code: 'custom', path: ['members', index], message })
      repeated(members.map((member) => member.key)).forEach((index) =>
        issue(index, '成员 key 重复')
      )
      repeated(
        members.map((member) =>
          member.kind === 'new' ? `new:${member.bot.name}` : `existing:${member.botId}`
        )
      ).forEach((index) => issue(index, '同一个 Bot 只能加入一次'))
    })
)

export type SquadProposal = z.infer<typeof SquadProposalSchema>
export type SquadProposalMember = SquadProposal['members'][number]
