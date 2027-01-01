// Zero-dependency sanitizer for squad_read chat responses so MCP/main chunks stay small.
export const GENERIC_FAILURE_REASON = 'This turn failed. Open the chat for details.'

/** Replace raw error text and splice warning-toned failure notices into chat entries for squad_read. */
export function sanitizeSquadReadChatResult(result: unknown): unknown {
  if (
    !result ||
    typeof result !== 'object' ||
    !('source' in result) ||
    result.source !== 'chat' ||
    !('entries' in result) ||
    !Array.isArray(result.entries)
  ) {
    return result
  }
  const notices =
    'failureNotices' in result && Array.isArray(result.failureNotices) ? result.failureNotices : []
  const byIndex = new Map<number, Record<string, unknown>[]>()
  for (const notice of notices) {
    if (!notice || typeof notice !== 'object') {
      continue
    }
    const reason =
      'reason' in notice && typeof notice.reason === 'string'
        ? notice.reason
        : GENERIC_FAILURE_REASON
    const rawIndex =
      'atIndex' in notice && typeof notice.atIndex === 'number' && Number.isInteger(notice.atIndex)
        ? notice.atIndex
        : result.entries.length
    const clamped = Math.max(0, Math.min(result.entries.length, rawIndex))
    const entry: Record<string, unknown> = {
      kind: 'error',
      text: reason,
      reason,
      ...('resumesAt' in notice && typeof notice.resumesAt === 'string'
        ? { resumesAt: notice.resumesAt }
        : {}),
      ...('resetsAt' in notice && typeof notice.resetsAt === 'string'
        ? { resetsAt: notice.resetsAt }
        : {})
    }
    const bucket = byIndex.get(clamped) ?? []
    bucket.push(entry)
    byIndex.set(clamped, bucket)
  }
  const entries: unknown[] = []
  for (let index = 0; index <= result.entries.length; index += 1) {
    const inserted = byIndex.get(index)
    if (inserted) {
      entries.push(...inserted)
    }
    if (index < result.entries.length) {
      const entry: unknown = result.entries[index]
      if (entry && typeof entry === 'object' && 'kind' in entry && entry.kind === 'error') {
        const reason =
          'reason' in entry && typeof entry.reason === 'string'
            ? entry.reason
            : GENERIC_FAILURE_REASON
        entries.push({ ...entry, text: reason, reason })
      } else {
        entries.push(entry)
      }
    }
  }
  const rest = Object.fromEntries(
    Object.entries(result).filter(([key]) => key !== 'failureNotices')
  )
  return { ...rest, entries }
}
