import type { ProviderRateLimits } from '../rate-limits/rate-limit-types'

type Reading = Pick<ProviderRateLimits, 'status' | 'updatedAt' | 'error'> & {
  usageMetadata?: unknown
}

/** What a host publishes for a provider it doesn't read: one that isn't installed there, or whose
 *  status bar item is the opt-out. */
export function isUsageReadingOff(reading: Reading | null | undefined): boolean {
  return (
    reading?.status === 'unavailable' &&
    reading.updatedAt === 0 &&
    reading.error === null &&
    reading.usageMetadata === undefined
  )
}
