import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'

const WINDOWS_ABSOLUTE_PATH = /[A-Za-z]:\\(?:[^\s"'<>|]+\\?)*/g
const POSIX_HOME_PATH = /\/(?:Users|home|var|tmp|private)\/[^\s"'<>]+/g

/** Strips local absolute paths from a host error message before showing it. */
export function sanitizeSquadMessage(raw: string): string {
  return raw.replace(WINDOWS_ABSOLUTE_PATH, '<path>').replace(POSIX_HOME_PATH, '<path>').trim()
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
