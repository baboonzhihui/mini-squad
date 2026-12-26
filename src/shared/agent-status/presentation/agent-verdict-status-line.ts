import {
  agentMainAgentVerdict,
  agentVerdictDisplayMark,
  type AgentMainAgentVerdictSource
} from '../lifecycle/agent-main-agent-verdict'
import type { AgentStatusEntry } from '../contracts/agent-status-types'
import { isProgramStatusRow } from '../../program-status/program-status-row'

type VerdictLineSource = AgentMainAgentVerdictSource &
  Partial<
    Pick<AgentStatusEntry, 'lastAssistantMessage' | 'agentType' | 'programStatus' | 'observation'>
  >

export type AgentVerdictLabels = Record<
  'interruptedByUser' | 'interrupted' | 'failed' | 'unconfirmed',
  string
>

const ENGLISH: AgentVerdictLabels = {
  interruptedByUser: 'Interrupted by user',
  interrupted: 'Interrupted',
  failed: 'Failed',
  unconfirmed: 'Couldn’t confirm'
}

/** Replace previews with the verdict: user Stop, interruption by a newer request, or crash failure. */
export function agentVerdictStatusLine(
  entry: VerdictLineSource,
  labels: AgentVerdictLabels = ENGLISH
): string | null {
  switch (agentVerdictDisplayMark(entry)) {
    case 'failed':
      return failedLine(entry, labels.failed)
    case 'interrupted':
      return agentMainAgentVerdict(entry) === 'cancellation'
        ? labels.interruptedByUser
        : labels.interrupted
    case 'unconfirmed':
      return labels.unconfirmed
    case null:
      return null
  }
}

// Only program errors are reliable one-line failure summaries; agent replies may be unrelated prose.
function failedLine(entry: VerdictLineSource, failed: string): string {
  if (!isProgramStatusRow(entry)) {
    return failed
  }
  const message = entry.lastAssistantMessage?.trim() || entry.programStatus?.message
  return message ? `${failed}: ${message}` : failed
}
