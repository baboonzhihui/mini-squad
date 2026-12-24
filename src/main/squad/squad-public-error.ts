// Sanitizes errors sent to clients/model UI: no local absolute paths, control characters or long dumps.
export function publicSquadErrorText(error: unknown, fallback = '请稍后重试'): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  if (raw === 'bot_name_taken') {
    return '已有同名的 Bot，请换个名称'
  }
  const redacted = raw
    .replace(/(?:[A-Za-z]:[\\/]|\\\\)[^\s'"`<>|]+/g, '<本地路径>')
    .replace(/\/(?:[^\s'"`<>|]+\/)+[^\s'"`<>|]*/g, '<本地路径>')
    .replace(/[\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!redacted) {
    return fallback
  }
  return redacted.length > 240 ? `${redacted.slice(0, 239)}…` : redacted
}
