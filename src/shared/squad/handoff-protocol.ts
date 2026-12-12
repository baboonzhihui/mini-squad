import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

/**
 * 迷你特战队（Squad）6 字段结构化定向交接协议 + 防死循环熔断器。
 * 强制要求点对点交接携带完整压缩上下文，避免全群广播与无限互踢。
 */
export const SQUAD_HANDOFF_FIELDS = [
  'goal',
  'completed',
  'changedFiles',
  'nextAction',
  'constraints',
  'acceptanceCriteria'
] as const

export type SquadHandoffField = (typeof SQUAD_HANDOFF_FIELDS)[number]

export const SquadHandoffPayloadSchema = lazyZodSchema(() =>
  z.object({
    /** 本次交接的单一明确目标 */
    goal: z.string().trim().min(1),
    /** 上一棒已完成的关键进展与结论 */
    completed: z.string().trim().min(1),
    /** 已修改或强相关的文件路径列表（无代码改动可填 ["无"]） */
    changedFiles: z.array(z.string().trim().min(1)).min(1),
    /** 明确要求下一棒执行的具体动作 */
    nextAction: z.string().trim().min(1),
    /** 不可违背的边界、技术约束或禁止触碰的模块 */
    constraints: z.string().trim().min(1),
    /** 可验证的完成标准（测试命令、行为预期等） */
    acceptanceCriteria: z.string().trim().min(1)
  })
)

export type SquadHandoffPayload = z.infer<typeof SquadHandoffPayloadSchema>

export type SquadHandoffValidationResult =
  | { ok: true; payload: SquadHandoffPayload }
  | { ok: false; missingFields: SquadHandoffField[] }

const FIELD_LABEL_MAP: readonly { field: SquadHandoffField; labels: readonly string[] }[] = [
  { field: 'goal', labels: ['目标', 'goal'] },
  { field: 'completed', labels: ['已完成', 'completed'] },
  { field: 'changedFiles', labels: ['变更文件', 'changedFiles', 'changed_files', '涉及文件'] },
  { field: 'nextAction', labels: ['待接力事项', '下一步', 'nextAction', 'next_action'] },
  { field: 'constraints', labels: ['约束与边界', '约束', 'constraints'] },
  { field: 'acceptanceCriteria', labels: ['验收标准', 'acceptanceCriteria', 'acceptance_criteria'] }
]

/**
 * 从 Bot 回复中解析 6 字段交接块：
 * 1) 优先解析 ```squad-handoff 或 ```json 代码块中的 JSON；
 * 2) 退而解析 Markdown 列表项（如 `- 目标：...` / `**目标**：...`）。
 */
export function parseSquadHandoffFromText(text: string): SquadHandoffValidationResult {
  const fenced = text.match(/```(?:squad-handoff|json)\s*\n([\s\S]*?)\n```/i)
  if (fenced?.[1]) {
    try {
      const parsedJson: unknown = JSON.parse(fenced[1])
      return validateSquadHandoff(parsedJson)
    } catch {
      // Fall through to Markdown key-value parser.
    }
  }

  const extracted: Record<string, unknown> = {}
  const lines = text.split(/\r?\n/)
  for (const rawLine of lines) {
    const cleaned = rawLine
      .trim()
      .replace(/^[-*+]\s+/, '')
      .replace(/^\*\*(.+?)\*\*/, '$1')
    for (const { field, labels } of FIELD_LABEL_MAP) {
      for (const label of labels) {
        const pattern = new RegExp(`^${label}\\s*[：:]\\s*(.+)$`, 'i')
        const match = cleaned.match(pattern)
        if (match?.[1]) {
          const value = match[1].trim()
          extracted[field] =
            field === 'changedFiles'
              ? value
                  .split(/[,，、;；]/)
                  .map((entry) => entry.trim().replace(/^`|`$/g, ''))
                  .filter(Boolean)
              : value
        }
      }
    }
  }
  return validateSquadHandoff(extracted)
}

function findSquadHandoffField(key: PropertyKey | undefined): SquadHandoffField | undefined {
  return SQUAD_HANDOFF_FIELDS.find((field) => field === key)
}

export function validateSquadHandoff(candidate: unknown): SquadHandoffValidationResult {
  const parsed = SquadHandoffPayloadSchema.safeParse(candidate)
  if (parsed.success) {
    return { ok: true, payload: parsed.data }
  }
  const missing = new Set<SquadHandoffField>()
  for (const issue of parsed.error.issues) {
    const field = findSquadHandoffField(issue.path[0])
    if (field !== undefined) {
      missing.add(field)
    }
  }
  return {
    ok: false,
    missingFields: missing.size > 0 ? [...missing] : [...SQUAD_HANDOFF_FIELDS]
  }
}

export function formatSquadHandoffMarkdown(payload: SquadHandoffPayload): string {
  return [
    `- **目标**：${payload.goal}`,
    `- **已完成**：${payload.completed}`,
    `- **变更文件**：${payload.changedFiles.map((file) => `\`${file}\``).join(', ')}`,
    `- **待接力事项**：${payload.nextAction}`,
    `- **约束与边界**：${payload.constraints}`,
    `- **验收标准**：${payload.acceptanceCriteria}`
  ].join('\n')
}

export type HandoffCircuitBreakerOptions = {
  /** 单条根请求下允许的最大连续自动交接跳数（默认 8） */
  maxHops?: number
  /** 同一对 (fromBotId -> toBotId) 允许重复交接的最大次数（默认 2，超过即判为互踢循环） */
  maxEdgeRepeats?: number
}

export type CircuitBreakerDecision =
  | { allowed: true; hopCount: number }
  | {
      allowed: false
      reason: 'max_hops_exceeded' | 'ping_pong_loop_detected'
      hopCount: number
      summary: string
    }

type ChainState = {
  hops: number
  edgeCounts: Map<string, number>
  tripped: boolean
}

/**
 * 群组自动交接熔断器：按 (groupId, rootRequestId) 追踪连续交接链路，
 * 防止 Bot 之间死循环互相甩锅，触发后暂停自动唤醒并交还用户决策。
 */
export class HandoffCircuitBreaker {
  private readonly maxHops: number
  private readonly maxEdgeRepeats: number
  private readonly chains = new Map<string, ChainState>()

  constructor(options: HandoffCircuitBreakerOptions = {}) {
    this.maxHops = options.maxHops ?? 8
    this.maxEdgeRepeats = options.maxEdgeRepeats ?? 2
  }

  private key(groupId: string, rootRequestId: string): string {
    return `${groupId}::${rootRequestId}`
  }

  /**
   * 检查并登记一次从 `fromBotId` 到 `toBotId` 的自动交接。
   * 若已触发熔断，则拒绝继续自动唤醒。
   */
  recordAndCheck(
    groupId: string,
    rootRequestId: string,
    fromBotId: string,
    toBotId: string
  ): CircuitBreakerDecision {
    const chainKey = this.key(groupId, rootRequestId)
    let state = this.chains.get(chainKey)
    if (!state) {
      state = { hops: 0, edgeCounts: new Map(), tripped: false }
      this.chains.set(chainKey, state)
    }

    if (state.tripped || state.hops >= this.maxHops) {
      state.tripped = true
      return {
        allowed: false,
        reason: 'max_hops_exceeded',
        hopCount: state.hops,
        summary: `已达到自动交接上限（${this.maxHops} 跳），熔断器已暂停后续自动唤醒，请由用户确认后再继续。`
      }
    }

    const edgeKey = `${fromBotId}->${toBotId}`
    const nextEdgeCount = (state.edgeCounts.get(edgeKey) ?? 0) + 1
    if (nextEdgeCount > this.maxEdgeRepeats) {
      state.tripped = true
      return {
        allowed: false,
        reason: 'ping_pong_loop_detected',
        hopCount: state.hops,
        summary: `检测到重复定向交接循环（同一路径超过 ${this.maxEdgeRepeats} 次），熔断器已暂停自动交接，请人工介入决策。`
      }
    }

    state.hops += 1
    state.edgeCounts.set(edgeKey, nextEdgeCount)
    return { allowed: true, hopCount: state.hops }
  }

  reset(groupId: string, rootRequestId: string): void {
    this.chains.delete(this.key(groupId, rootRequestId))
  }

  getHopCount(groupId: string, rootRequestId: string): number {
    return this.chains.get(this.key(groupId, rootRequestId))?.hops ?? 0
  }

  getGroupStatus(groupId: string): { maxHops: number; hopCount: number; tripped: boolean } {
    const prefix = `${groupId}::`
    let hopCount = 0
    let tripped = false
    for (const [chainKey, chainState] of this.chains.entries()) {
      if (chainKey.startsWith(prefix)) {
        if (chainState.hops > hopCount) {
          hopCount = chainState.hops
        }
        if (chainState.tripped) {
          tripped = true
        }
      }
    }
    return { maxHops: this.maxHops, hopCount, tripped }
  }
}
