const GIB = 1024 ** 3
const GROUP_START_MEMORY = 1.5 * GIB
const GROUP_START_RAMP_MS = 90_000

export function nextGroupWithMemory(input: {
  waiting: readonly { groupId: string; sequence: number }[]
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
  const first = waiting.reduce<(typeof waiting)[number] | undefined>(
    (earliest, entry) => (!earliest || entry.sequence < earliest.sequence ? entry : earliest),
    undefined
  )
  if (active.size === 0 && admittedAt.size === 0) {
    return first?.groupId
  }
  const starting = [...admittedAt.values()].filter((at) => now - at < GROUP_START_RAMP_MS)
  const required = reserveGb * GIB + (starting.length + 1) * GROUP_START_MEMORY
  return availableMemory >= required ? first?.groupId : undefined
}
