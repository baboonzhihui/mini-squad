// Standalone global role-template change block emitted by the Squad manager and confirmed by the owner.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { formatZodError } from './squad-proposal'
import {
  isBuiltinSquadRoleId,
  SquadRoleIdSchema,
  SquadRoleProfileSchema
} from './squad-role-profile'

export const SQUAD_ROLE_ACTION_FENCE = 'squad-role'
export const SQUAD_ROLE_ACTION_VERSION = 1
export const SQUAD_ROLE_ACTION_MAX_OPS = 8

export const SquadRoleActionIdSchema = lazyZodSchema(() =>
  z
    .string()
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,79}$/, 'actionId 需为 3-80 位字母、数字、下划线或连字符')
)
export const SquadRoleUpsertOperationSchema = lazyZodSchema(() =>
  z
    .object({
      action: z.literal('upsert'),
      role: SquadRoleProfileSchema.superRefine((role, ctx) => {
        const builtin = isBuiltinSquadRoleId(role.id)
        if (builtin && role.source !== 'builtin') {
          ctx.addIssue({
            code: 'custom',
            path: ['source'],
            message: '修改内置角色模板时 source 必须为 builtin'
          })
        }
        if (!builtin && role.source !== 'custom') {
          ctx.addIssue({
            code: 'custom',
            path: ['source'],
            message: '自定义角色模板的 source 必须为 custom'
          })
        }
      })
    })
    .strict()
)
export const SquadRoleDeleteOperationSchema = lazyZodSchema(() =>
  z
    .object({
      action: z.literal('delete'),
      roleId: SquadRoleIdSchema.refine((id) => !isBuiltinSquadRoleId(id), '内置角色只读，不能删除')
    })
    .strict()
)
export const SquadRoleActionOperationSchema = lazyZodSchema(() =>
  z.discriminatedUnion('action', [SquadRoleUpsertOperationSchema, SquadRoleDeleteOperationSchema])
)

export const SquadRoleActionSchema = lazyZodSchema(() =>
  z
    .object({
      version: z.literal(SQUAD_ROLE_ACTION_VERSION),
      actionId: SquadRoleActionIdSchema,
      summary: z.string().trim().max(500).optional(),
      operations: z.array(SquadRoleActionOperationSchema).min(1).max(SQUAD_ROLE_ACTION_MAX_OPS)
    })
    .strict()
    .superRefine((value, ctx) => {
      const seen = new Set<string>()
      value.operations.forEach((op, index) => {
        const targetId = (op.action === 'upsert' ? op.role.id : op.roleId).toLowerCase()
        if (seen.has(targetId)) {
          ctx.addIssue({
            code: 'custom',
            path: ['operations', index, op.action === 'upsert' ? 'role' : 'roleId'],
            message: `操作目标角色 id 重复：${op.action === 'upsert' ? op.role.id : op.roleId}`
          })
        }
        seen.add(targetId)
      })
    })
)

export type SquadRoleActionOperation = z.infer<typeof SquadRoleActionOperationSchema>
export type SquadRoleAction = z.infer<typeof SquadRoleActionSchema>

export type SquadRoleActionParseResult =
  | { status: 'none'; displayText: string }
  | { status: 'invalid'; error: string; displayText: string }
  | { status: 'ok'; action: SquadRoleAction; displayText: string; rawJson: string }

type FenceScan =
  | { ok: true; blocks: string[]; displayText: string }
  | { ok: false; error: string; displayText: string }

const OPEN_FENCE = /^\s*```squad-role\s*$/i
const CLOSE_FENCE = /^\s*```\s*$/

function cleanDisplayText(text: string): string {
  return text.replace(/\n{3,}/g, '\n\n').trim()
}

/** Extracts all `squad-role` fenced JSON blocks and removes them from the readable reply. */
export function extractSquadRoleActionBlocks(text: string): FenceScan {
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
      error: `squad-role 角色变更块缺少结束的 \`\`\` 围栏`,
      displayText: cleanDisplayText(kept.join('\n'))
    }
  }
  return { ok: true, blocks, displayText: cleanDisplayText(kept.join('\n')) }
}

/** The reply text shown in chat, with any `squad-role` blocks removed. */
export function stripSquadRoleActionBlocks(text: string): string {
  return extractSquadRoleActionBlocks(text).displayText
}

/** Validates one raw JSON string as a role action; never throws. */
export function parseSquadRoleActionJson(
  rawJson: string
): { ok: true; action: SquadRoleAction } | { ok: false; error: string } {
  const trimmed = rawJson.trim()
  if (!trimmed) {
    return { ok: false, error: 'squad-role 角色变更块为空' }
  }
  let value: unknown
  try {
    value = JSON.parse(trimmed)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { ok: false, error: `角色变更 JSON 无法解析：${reason}` }
  }
  const parsed = SquadRoleActionSchema.safeParse(value)
  if (!parsed.success) {
    return { ok: false, error: `角色变更格式无效：${formatZodError(parsed.error)}` }
  }
  return { ok: true, action: parsed.data }
}

/** Parses a manager reply for at most one `squad-role` fenced JSON block. */
export function parseSquadRoleAction(text: string): SquadRoleActionParseResult {
  const extracted = extractSquadRoleActionBlocks(text)
  if (!extracted.ok) {
    return { status: 'invalid', error: extracted.error, displayText: extracted.displayText }
  }
  if (extracted.blocks.length === 0) {
    return { status: 'none', displayText: extracted.displayText }
  }
  if (extracted.blocks.length > 1) {
    return {
      status: 'invalid',
      error: '回复中只能包含一个 squad-role 角色变更块',
      displayText: extracted.displayText
    }
  }
  const rawJson = extracted.blocks[0] ?? ''
  const parsed = parseSquadRoleActionJson(rawJson)
  if (!parsed.ok) {
    return { status: 'invalid', error: parsed.error, displayText: extracted.displayText }
  }
  return { status: 'ok', action: parsed.action, displayText: extracted.displayText, rawJson }
}

/** Formats a role action as the fenced block the manager model is instructed to emit. */
export function formatSquadRoleActionBlock(action: SquadRoleAction): string {
  return `\`\`\`${SQUAD_ROLE_ACTION_FENCE}\n${JSON.stringify(action, null, 2)}\n\`\`\``
}
