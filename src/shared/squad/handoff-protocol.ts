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

const LIST_MARK = /^\s*(?:[-*+]|\d+[.、)])\s+/u
const FILE_PATH =
  /^[^\s\u3000-\u303f\uff00-\uffef\p{Script=Han}]*[./\\][^\s\u3000-\u303f\uff00-\uffef]*$/u

/** 每行一项；只有整行都是路径时才按逗号拆开，带说明的文字保持原样。 */
function changedFileEntries(value: string): string[] {
  return value.split('\n').flatMap((line) => {
    const text = line.replace(LIST_MARK, '').trim()
    const parts = text
      .split(/[,，、;；]/)
      .map((part) => part.trim().replace(/^`([^`]+)`$/, '$1'))
      .filter(Boolean)
    return parts.length > 0 && parts.every(isSquadHandoffPath) ? parts : text ? [text] : []
  })
}

export function isSquadHandoffPath(entry: string): boolean {
  return FILE_PATH.test(entry)
}

/** 该行若是某个字段的开头，返回字段与同一行里的内容。 */
function handoffFieldLine(line: string): { field: SquadHandoffField; value: string } | null {
  const cleaned = line.replace(LIST_MARK, '').trim().replace(/\*\*/g, '')
  for (const { field, labels } of FIELD_LABEL_MAP) {
    for (const label of labels) {
      const match = new RegExp(`^${label}\\s*[：:]\\s*(.*)$`, 'i').exec(cleaned)
      if (match) {
        // 只去掉标签上的加粗，正文里的保留。
        const plain = line.replace(LIST_MARK, '').trim()
        const value = plain.replace(/^(?:\*\*)?[^：:]*[：:](?:\*\*)?\s*/, '')
        return { field, value: value.trim() }
      }
    }
  }
  return null
}

/** 解析交接块，并返回去掉交接块后剩下的正文，避免同一内容显示两遍。 */
export function splitSquadHandoff(
  text: string
): { payload: SquadHandoffPayload; rest: string } | null {
  const fenced = /```(?:squad-handoff|json)\s*\n([\s\S]*?)\n```/i.exec(text)
  if (fenced?.[1]) {
    try {
      const parsed = validateSquadHandoff(JSON.parse(fenced[1]))
      return parsed.ok
        ? { payload: parsed.payload, rest: text.replace(fenced[0], '').trim() }
        : null
    } catch {
      // 不是合法 JSON 时按 Markdown 列表解析。
    }
  }
  const values = new Map<SquadHandoffField, string[]>()
  const rest: string[] = []
  let open: string[] | null = null
  for (const line of text.split(/\r?\n/)) {
    const found = handoffFieldLine(line)
    if (found) {
      open = found.value ? [found.value] : []
      values.set(found.field, open)
    } else if (open && /^\s+\S/.test(line)) {
      open.push(line.trim())
    } else {
      open = null
      rest.push(line)
    }
  }
  const candidate = Object.fromEntries(
    [...values].map(([field, lines]) => {
      const value = lines.join('\n')
      return [field, field === 'changedFiles' ? changedFileEntries(value) : value]
    })
  )
  const parsed = validateSquadHandoff(candidate)
  return parsed.ok ? { payload: parsed.payload, rest: rest.join('\n').trim() } : null
}

/**
 * 从 Bot 回复中解析 6 字段交接块：优先 ```squad-handoff / ```json 代码块，
 * 其次 Markdown 列表项（如 `- 目标：...` / `**目标**：...`，可带缩进的续行）。
 */
export function parseSquadHandoffFromText(text: string): SquadHandoffValidationResult {
  const split = splitSquadHandoff(text)
  if (split) {
    return { ok: true, payload: split.payload }
  }
  const given = new Set(text.split(/\r?\n/).map((line) => handoffFieldLine(line)?.field))
  const missingFields = SQUAD_HANDOFF_FIELDS.filter((field) => !given.has(field))
  return {
    ok: false,
    missingFields: missingFields.length > 0 ? missingFields : [...SQUAD_HANDOFF_FIELDS]
  }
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
    this.begin(groupId, rootRequestId)
    const state = this.chains.get(chainKey)!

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

  /** 新请求从零计数，群状态随之切换到它。 */
  begin(groupId: string, rootRequestId: string): void {
    const chainKey = this.key(groupId, rootRequestId)
    if (!this.chains.has(chainKey)) {
      this.chains.set(chainKey, { hops: 0, edgeCounts: new Map(), tripped: false })
    }
  }

  /** 本群最新一条请求的状态；更早请求的熔断不再影响它。 */
  getGroupStatus(groupId: string): { maxHops: number; hopCount: number; tripped: boolean } {
    const prefix = `${groupId}::`
    const latest = [...this.chains].findLast(([chainKey]) => chainKey.startsWith(prefix))?.[1]
    return {
      maxHops: this.maxHops,
      hopCount: latest?.hops ?? 0,
      tripped: latest?.tripped ?? false
    }
  }
}
