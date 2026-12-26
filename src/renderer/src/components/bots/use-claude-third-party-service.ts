import { useEffect, useState } from 'react'
import { callBotRpc } from '@/lib/bot-hosts'
import {
  SquadClaudeServiceResultSchema,
  type ClaudeThirdPartyService
} from '../../../../shared/bots/claude-third-party-service'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'

const FRESH_MS = 30_000
const reads = new Map<
  ExecutionHostId,
  { at: number; answer: Promise<ClaudeThirdPartyService | null> }
>()

function read(hostId: ExecutionHostId): Promise<ClaudeThirdPartyService | null> {
  const kept = reads.get(hostId)
  if (kept && Date.now() - kept.at < FRESH_MS) {
    return kept.answer
  }
  const answer = callBotRpc<unknown>({ hostId }, 'squad.claude.service', {}).then(
    (result) => SquadClaudeServiceResultSchema.safeParse(result).data?.service ?? null,
    // An older or disconnected host can't say.
    () => null
  )
  reads.set(hostId, { at: Date.now(), answer })
  return answer
}

/** The third-party service Claude Code on this host is set to use; null when it uses Anthropic's. */
export function useClaudeThirdPartyService(
  hostId: ExecutionHostId,
  enabled: boolean
): ClaudeThirdPartyService | null {
  const [found, setFound] = useState<{
    hostId: ExecutionHostId
    service: ClaudeThirdPartyService | null
  } | null>(null)
  useEffect(() => {
    if (!enabled) {
      return
    }
    let live = true
    void read(hostId).then((service) => {
      if (live) {
        setFound({ hostId, service })
      }
    })
    return () => {
      live = false
    }
  }, [hostId, enabled])
  return enabled && found?.hostId === hostId ? found.service : null
}
