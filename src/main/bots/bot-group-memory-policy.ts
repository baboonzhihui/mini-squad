const GIB = 1024 ** 3
const GROUP_START_MEMORY = 1.5 * GIB
const GROUP_START_RAMP_MS = 90_000

export function nextGroupWithMemory(input: {
  waiting: readonly {
    groupId: string
    sequence: number
    createdAt?: number
    operationId?: string
    source?: 'mail'
  }[]
  active: ReadonlySet<string>
  admittedAt: ReadonlyMap<string, number>
  availableMemory: number
  reserveGb: number
  now: number
}): string | undefined {
  const { waiting, active, admittedAt, availableMemory, reserveGb, now } = input
  const continuing = waiting.find(({ groupId }) => admittedAt.has(groupId))
  if (continuing) {
    return continuing.groupId
  }
  const first = waiting.toSorted(
    (a, b) =>
      (a.createdAt ?? 0) - (b.createdAt ?? 0) ||
      Number(a.source === 'mail') - Number(b.source === 'mail') ||
      a.sequence - b.sequence ||
      (a.operationId ?? '').localeCompare(b.operationId ?? '')
  )[0]
  const queued = new Set(waiting.map(({ groupId }) => groupId))
  if (
    ![...admittedAt.keys()].some((id) => id !== first?.groupId) &&
    ![...active].some((id) => id !== first?.groupId && !queued.has(id))
  ) {
    return first?.groupId
  }
  const starting = [...admittedAt.values()].filter((at) => now - at < GROUP_START_RAMP_MS)
  const required = reserveGb * GIB + (starting.length + 1) * GROUP_START_MEMORY
  return availableMemory >= required ? first?.groupId : undefined
}
