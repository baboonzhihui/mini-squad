import { useAppStore } from '@/store'
import type { BotAgent } from '../../../../shared/bot-types'
import type { RateLimitState } from '../../../../shared/agent-usage/rate-limits/rate-limit-types'

/** One small app planned, built and tested took a member's engine about this much of its window. */
const LOW_QUOTA_PERCENT = 35

function engineLimits(state: RateLimitState, agent: BotAgent, model: string | undefined) {
  switch (agent) {
    case 'claude':
      return state.claude
    case 'codex':
      return state.codex
    case 'antigravity':
      return state.antigravity
    case 'cursor':
      return state.cursor
    case 'opencode':
    case 'opencode2':
      return model?.startsWith('opencode-go/') ? state.opencodeGo : null
  }
}

/** What is left of the engine's tightest window, in percent, once it may not last a group's task. */
export function useLowEngineQuota(
  agent: BotAgent | undefined,
  model: string | undefined
): number | null {
  return useAppStore((state) => {
    const limits = agent && engineLimits(state.rateLimits, agent, model)
    if (!limits || limits.status !== 'ok') {
      return null
    }
    const used = [limits.session, limits.weekly, limits.monthly].flatMap((window) =>
      window ? [window.usedPercent] : []
    )
    const left = used.length > 0 ? Math.max(0, Math.round(100 - Math.max(...used))) : 100
    return left <= LOW_QUOTA_PERCENT ? left : null
  })
}
