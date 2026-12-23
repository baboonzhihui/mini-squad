// The manager's structured squad proposal: edited by the owner, re-validated and applied by the host.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BOT_AGENTS } from '../bot-types'
import { BOT_GROUP_NAME_MAX_LENGTH } from './bot-group-pick'
import { BotNameSchema } from './bot-record-schemas'
import {
  SQUAD_ROLE_LIMITS,
  SquadRoleHandleSchema,
  SquadRoleIdSchema,
  SquadRoleMascotSchema,
  SquadRoleProfileSchema,
  SquadRoleSkillsSchema,
  isBuiltinSquadRoleId
} from './squad-role-profile'

export const SQUAD_PROPOSAL_FENCE = 'squad-proposal'
export const SQUAD_PROPOSAL_VERSION = 1
export const SQUAD_PROPOSAL_MIN_MEMBERS = 2
export const SQUAD_PROPOSAL_MAX_MEMBERS = 12

export const SquadProposalIdSchema = lazyZodSchema(() =>
  z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,79}$/, 'proposalId 需为 3-80 位字母、数字、下划线或连字符')
)

const MemberKeySchema = lazyZodSchema(() =>
  z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/, '成员 key 需为字母、数字、下划线或连字符')
)

const PurposeSchema = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .refine((value) => !/\p{Cc}/u.test(value), '不能包含控制字符或换行')
)

const OptionalLine = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/\p{Cc}/u.test(value), '不能包含控制字符或换行')
    .optional()

export const SquadProposalStaffingSchema = lazyZodSchema(() =>
  z.discriminatedUnion('mode', [
    z
      .object({
        mode: z.literal('reuse'),
        botId: z.string().trim().min(1).max(128)
      })
      .strict(),
    z
      .object({
        mode: z.literal('new')
      })
      .strict()
  ])
)

export const SquadProposalMemberSchema = lazyZodSchema(() =>
  z
    .object({
      key: MemberKeySchema,
      roleId: SquadRoleIdSchema,
      name: BotNameSchema,
      handle: SquadRoleHandleSchema,
      purpose: PurposeSchema,
      watches: OptionalLine(300),
      does: OptionalLine(500),
      reports: OptionalLine(200),
      skills: SquadRoleSkillsSchema,
      agent: z.enum(BOT_AGENTS),
      /** Default model for new member chats; the owner can still pick another model manually. */
      defaultModel: OptionalLine(256),
      mascot: SquadRoleMascotSchema.optional(),
      selected: z.boolean(),
      staffing: SquadProposalStaffingSchema,
      /** Inline custom role definition when no library role fits. */
      customRole: SquadRoleProfileSchema.optional(),
      saveRoleToLibrary: z.boolean().optional()
    })
    .strict()
    .superRefine((member, ctx) => {
      if (!member.customRole) {
        return
      }
      if (member.customRole.source !== 'custom') {
        ctx.addIssue({
          code: 'custom',
          path: ['customRole', 'source'],
          message: '行内自定义角色的 source 必须为 custom'
        })
      }
      if (member.customRole.id !== member.roleId) {
        ctx.addIssue({
          code: 'custom',
          path: ['customRole', 'id'],
          message: 'customRole.id 必须与成员的 roleId 一致'
        })
      }
      if (isBuiltinSquadRoleId(member.customRole.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['customRole', 'id'],
          message: '行内自定义角色不能使用内置角色 id'
        })
      }
    })
)

export const SquadProposalSchema = lazyZodSchema(() =>
  z
    .object({
      version: z.literal(SQUAD_PROPOSAL_VERSION),
      proposalId: SquadProposalIdSchema,
      groupName: z
        .string()
        .trim()
        .min(1)
        .max(BOT_GROUP_NAME_MAX_LENGTH)
        .refine((value) => !/\p{Cc}/u.test(value), '群组名称不能包含控制字符或换行'),
      projectId: z.string().trim().min(1).max(256),
      groupDescription: z.string().trim().max(1000).optional(),
      managerSummary: z.string().trim().max(2000).optional(),
      members: z
        .array(SquadProposalMemberSchema)
        .min(SQUAD_PROPOSAL_MIN_MEMBERS)
        .max(SQUAD_PROPOSAL_MAX_MEMBERS)
    })
    .strict()
    .superRefine((proposal, ctx) => {
      const keys = new Set<string>()
      const handles = new Set<string>()
      const names = new Set<string>()
      let selected = 0
      proposal.members.forEach((member, index) => {
        const key = member.key.toLowerCase()
        if (keys.has(key)) {
          ctx.addIssue({
            code: 'custom',
            path: ['members', index, 'key'],
            message: `成员 key 重复：${member.key}`
          })
        }
        keys.add(key)
        const handle = member.handle.toLocaleLowerCase()
        if (handles.has(handle)) {
          ctx.addIssue({
            code: 'custom',
            path: ['members', index, 'handle'],
            message: `成员 handle 重复：${member.handle}`
          })
        }
        handles.add(handle)
        const name = member.name.toLocaleLowerCase()
        if (names.has(name)) {
          ctx.addIssue({
            code: 'custom',
            path: ['members', index, 'name'],
            message: `成员名称重复：${member.name}`
          })
        }
        names.add(name)
        if (member.selected) {
          selected += 1
        }
      })
      if (selected < SQUAD_PROPOSAL_MIN_MEMBERS) {
        ctx.addIssue({
          code: 'custom',
          path: ['members'],
          message: `至少需要选择 ${SQUAD_PROPOSAL_MIN_MEMBERS} 名成员`
        })
      }
    })
)

export type SquadProposalStaffing = z.infer<typeof SquadProposalStaffingSchema>
export type SquadProposalMember = z.infer<typeof SquadProposalMemberSchema>
export type SquadProposal = z.infer<typeof SquadProposalSchema>

export type SquadProposalParseResult =
  | { status: 'none'; displayText: string }
  | { status: 'invalid'; error: string; displayText: string }
  | { status: 'ok'; proposal: SquadProposal; displayText: string; rawJson: string }

type FenceScan =
  | { ok: true; blocks: string[]; displayText: string }
  | { ok: false; error: string; displayText: string }

const OPEN_FENCE = /^\s*```squad-proposal\s*$/i
const CLOSE_FENCE = /^\s*```\s*$/

/** Extracts all `squad-proposal` fenced JSON blocks and removes them from the readable reply. */
export function extractSquadProposalBlocks(text: string): FenceScan {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: string[] = []
  const kept: string[] = []
  let inBlock = false
  let current: string[] = []
  for (const line of lines) {
    if (!inBlock) {
      if (OPEN_FENCE.test(line)) {
        inBlock = true
        current = []
        continue
      }
      kept.push(line)
      continue
    }
    if (CLOSE_FENCE.test(line)) {
      blocks.push(current.join('\n').trim())
      inBlock = false
      current = []
      continue
    }
    current.push(line)
  }
  if (inBlock) {
    return {
      ok: false,
      error: `squad-proposal 方案块缺少结束的 \`\`\` 围栏`,
      displayText: cleanDisplayText(kept.join('\n'))
    }
  }
  return { ok: true, blocks, displayText: cleanDisplayText(kept.join('\n')) }
}

/** The reply text shown in chat, with any `squad-proposal` blocks removed. */
export function stripSquadProposalBlocks(text: string): string {
  return extractSquadProposalBlocks(text).displayText
}

function cleanDisplayText(text: string): string {
  return text.replace(/\n{3,}/g, '\n\n').trim()
}

export function formatZodError(error: z.ZodError): string {
  return error.issues
    .slice(0, 8)
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : 'proposal'
      return `${path}: ${issue.message}`
    })
    .join('; ')
}

/** Validates one raw JSON string as a proposal; never throws. */
export function parseSquadProposalJson(
  rawJson: string
): { ok: true; proposal: SquadProposal } | { ok: false; error: string } {
  const trimmed = rawJson.trim()
  if (!trimmed) {
    return { ok: false, error: 'squad-proposal 方案块为空' }
  }
  let value: unknown
  try {
    value = JSON.parse(trimmed)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { ok: false, error: `方案 JSON 无法解析：${reason}` }
  }
  const parsed = SquadProposalSchema.safeParse(value)
  if (!parsed.success) {
    return { ok: false, error: `方案格式无效：${formatZodError(parsed.error)}` }
  }
  return { ok: true, proposal: parsed.data }
}

/** Parses a manager reply: ordinary text plus at most one `squad-proposal` fenced JSON block. */
export function parseSquadProposal(text: string): SquadProposalParseResult {
  const extracted = extractSquadProposalBlocks(text)
  if (!extracted.ok) {
    return { status: 'invalid', error: extracted.error, displayText: extracted.displayText }
  }
  if (extracted.blocks.length === 0) {
    return { status: 'none', displayText: extracted.displayText }
  }
  if (extracted.blocks.length > 1) {
    return {
      status: 'invalid',
      error: '回复中只能包含一个 squad-proposal 方案块',
      displayText: extracted.displayText
    }
  }
  const rawJson = extracted.blocks[0] ?? ''
  const parsed = parseSquadProposalJson(rawJson)
  if (!parsed.ok) {
    return { status: 'invalid', error: parsed.error, displayText: extracted.displayText }
  }
  return { status: 'ok', proposal: parsed.proposal, displayText: extracted.displayText, rawJson }
}

/** Formats a proposal as the fenced block the manager model is instructed to emit. */
export function formatSquadProposalBlock(proposal: SquadProposal): string {
  return `\`\`\`${SQUAD_PROPOSAL_FENCE}\n${JSON.stringify(proposal, null, 2)}\n\`\`\``
}

const MEMBER_FIELD_MAX = SQUAD_ROLE_LIMITS.purpose
export const SQUAD_PROPOSAL_FIELD_LIMITS = {
  groupDescription: 1000,
  managerSummary: 2000,
  memberPurpose: MEMBER_FIELD_MAX,
  memberWatches: 300,
  memberDoes: 500,
  memberReports: 200
} as const
