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

const HEADING = /^\s{0,3}#{1,6}\s+/
const SECTION_END = /^\s*(?:#{1,6}\s|-{3,}\s*$|@)/

/** 单独成行的小标题写法（`### 目标`、`**目标**`）；内容在它下面各行。 */
function handoffHeading(line: string): SquadHandoffField | null {
  const text = line.trim()
  if (!HEADING.test(line) && !/^\*\*[^*]+\*\*[：:]?$/.test(text)) {
    return null
  }
  const name = text
    .replace(HEADING, '')
    .replace(/\*\*|[：:]\s*$/g, '')
    .replace(/^\s*(?:\d+[.、)]|[^\p{L}\p{N}]+)\s*/u, '')
    .replace(/\s*[（(].*[)）]\s*$/, '')
    .trim()
    .toLowerCase()
  return (
    FIELD_LABEL_MAP.find(({ labels }) => labels.some((label) => label.toLowerCase() === name))
      ?.field ?? null
  )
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
  let section = false
  for (const line of text.split(/\r?\n/)) {
    const heading = handoffHeading(line)
    const found = heading ? { field: heading, value: '' } : handoffFieldLine(line)
    // 小标题下的正文里也会出现“约束：…”，缩进的或已写过的不算新字段。
    if (found && (heading || !section || (/^\S/.test(line) && !values.has(found.field)))) {
      open = found.value ? [found.value] : []
      section = heading !== null
      values.set(found.field, open)
    } else if (open && section && !SECTION_END.test(line)) {
      open.push(line.trimEnd())
    } else if (open && /^\s+\S/.test(line)) {
      open.push(line.trim())
    } else {
      open = null
      section = false
      rest.push(line)
    }
  }
  const candidate = Object.fromEntries(
    [...values].map(([field, lines]) => {
      const value = lines.join('\n').trim()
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
  const given = new Set(
    text.split(/\r?\n/).map((line) => handoffHeading(line) ?? handoffFieldLine(line)?.field)
  )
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
  /** 单条根请求下允许的最大连续自动交接跳数（默认 12） */
  maxHops?: number
  /** 同一对 (fromBotId -> toBotId) 内容几乎没变的交接最多几次（默认 2，超过即判为互踢循环） */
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
  /** 从上次放行算起的跳数，到上限就停。 */
  hops: number
  /** 从用户发起或确认继续算起的全部跳数。 */
  total: number
  /** 每条路径上交接过的内容；有新内容的往返不算空转。 */
  edges: Map<string, { words: ReadonlySet<string>; count: number }[]>
  tripped: boolean
}

/** 内容按两字一组取词，中英文都能比较；太长只看开头。 */
function handoffWords(content: string): ReadonlySet<string> {
  const text = content
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .slice(0, 4_000)
  return new Set(
    Array.from({ length: Math.max(0, text.length - 1) }, (_, at) => text.slice(at, at + 2))
  )
}

/** 八成以上的词相同就当作同一次交接。 */
function sameHandoff(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  let shared = 0
  for (const word of a) {
    shared += b.has(word) ? 1 : 0
  }
  const total = a.size + b.size - shared
  return total === 0 || shared / total >= 0.8
}

/**
 * 群组自动交接熔断器：按 (groupId, rootRequestId) 追踪连续交接链路，
 * 防止 Bot 之间死循环互相甩锅，触发后先停住，由管家或用户决定是否继续。
 */
export class HandoffCircuitBreaker {
  private readonly maxHops: number
  private readonly maxEdgeRepeats: number
  private readonly chains = new Map<string, ChainState>()

  constructor(options: HandoffCircuitBreakerOptions = {}) {
    this.maxHops = options.maxHops ?? 12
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
    toBotId: string,
    content = ''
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
        summary: `已经自动交接 ${state.total} 次，先停一下，等你确认后再继续。`
      }
    }

    const edgeKey = `${fromBotId}->${toBotId}`
    const words = handoffWords(content)
    const seen = state.edges.get(edgeKey) ?? []
    const same = seen.find((entry) => sameHandoff(entry.words, words)) ?? { words, count: 0 }
    if (same.count + 1 > this.maxEdgeRepeats) {
      state.tripped = true
      return {
        allowed: false,
        reason: 'ping_pong_loop_detected',
        hopCount: state.hops,
        summary: `连续 ${same.count + 1} 次交接的内容几乎一样，没有新的进展，已暂停自动交接，请你决定是否继续。`
      }
    }

    state.hops += 1
    state.total += 1
    same.count += 1
    state.edges.set(edgeKey, seen.includes(same) ? seen : [...seen, same])
    return { allowed: true, hopCount: state.hops }
  }

  reset(groupId: string, rootRequestId: string): void {
    this.chains.delete(this.key(groupId, rootRequestId))
  }

  /** 管家放行：重新数一轮，总数照旧；不改变哪条请求算最新。 */
  extend(groupId: string, rootRequestId: string): void {
    this.begin(groupId, rootRequestId)
    const state = this.chains.get(this.key(groupId, rootRequestId))!
    state.hops = 0
    state.edges.clear()
    state.tripped = false
  }

  getHopCount(groupId: string, rootRequestId: string): number {
    return this.chains.get(this.key(groupId, rootRequestId))?.hops ?? 0
  }

  /** 新请求从零计数，群状态随之切换到它。 */
  begin(groupId: string, rootRequestId: string): void {
    const chainKey = this.key(groupId, rootRequestId)
    if (!this.chains.has(chainKey)) {
      this.chains.set(chainKey, { hops: 0, total: 0, edges: new Map(), tripped: false })
    }
  }

  /** 本群最新一条请求的状态；更早请求的熔断不再影响它。 */
  getGroupStatus(groupId: string): {
    maxHops: number
    hopCount: number
    total: number
    tripped: boolean
  } {
    const prefix = `${groupId}::`
    const latest = [...this.chains].findLast(([chainKey]) => chainKey.startsWith(prefix))?.[1]
    return {
      maxHops: this.maxHops,
      hopCount: latest?.hops ?? 0,
      total: latest?.total ?? 0,
      tripped: latest?.tripped ?? false
    }
  }
}
