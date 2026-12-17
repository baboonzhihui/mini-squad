import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'

const WINDOWS_ABSOLUTE_PATH = /[A-Za-z]:[\\/](?:[^\s"'<>|\\/]+[\\/]?)*/g
const UNC_PATH = /(?:\\\\|\/\/)[^\s\\/]+[\\/][^\s"'<>|]+(?:[\\/][^\s"'<>|]*)*/g
const FILE_URL = /file:\/\/[^\s"'<>]+/gi
const POSIX_ABSOLUTE_PATH = /(?:^|[\s("'`])\/(?:[A-Za-z0-9._-]+\/)+[A-Za-z0-9._-]*/g
const MAX_ERROR_LENGTH = 400

/** Strips local absolute paths, control characters and stack noise before showing an error. */
export function sanitizeSquadMessage(raw: string): string {
  const cleaned = raw
    .replace(FILE_URL, '<path>')
    .replace(UNC_PATH, '<path>')
    .replace(WINDOWS_ABSOLUTE_PATH, '<path>')
    .replace(POSIX_ABSOLUTE_PATH, (match) => {
      const prefix = /^[\s("'`]/.test(match) ? match[0]! : ''
      return `${prefix}<path>`
    })
    .replace(/[\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned.length > MAX_ERROR_LENGTH ? `${cleaned.slice(0, MAX_ERROR_LENGTH - 1)}…` : cleaned
}

/** A readable error for the manager UI: RPC words only, never stack traces or local paths. */
export function squadManagerErrorMessage(error: unknown): string {
  if (typeof error === 'string') {
    return sanitizeSquadMessage(error) || '操作失败，请稍后重试'
  }
  if (error instanceof Error) {
    return sanitizeSquadMessage(error.message) || '操作失败，请稍后重试'
  }
  if (typeof error === 'object' && error !== null) {
    const record = error as { message?: unknown; data?: unknown }
    if (typeof record.message === 'string') {
      return sanitizeSquadMessage(record.message) || '操作失败，请稍后重试'
    }
  }
  return '操作失败，请稍后重试'
}

/** RPC error code when the host sent one. */
export function squadManagerErrorCode(error: unknown): string | null {
  if (error instanceof RuntimeRpcCallError) {
    return error.code
  }
  if (typeof error === 'object' && error !== null) {
    const record = error as { code?: unknown }
    if (typeof record.code === 'string') {
      return record.code
    }
  }
  return null
}
