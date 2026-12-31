// The agents an existing profile already works with, read once when AI providers became installable, so an
// upgrade never takes away one that is in use. Anything it can't tell counts as in use.
import { isTuiAgent } from '../../shared/agent-launch/catalog/tui-agent-config'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { readOwnAiProviderSignIns, readSavedAiProviderSignIns } from './ai-provider-sign-ins'

const AGENT_KEYS = new Set([
  'agent',
  'agentId',
  'agentType',
  'launchAgent',
  'createdWithAgent',
  'defaultAgent',
  'provider'
])

/** Adds every agent named under an agent key anywhere in saved state. */
export function collectNamedAgents(value: unknown, into: Set<string>): void {
  const waiting: unknown[] = [value]
  while (waiting.length > 0) {
    const next = waiting.pop()
    if (typeof next !== 'object' || next === null) {
      continue
    }
    for (const [key, entry] of Object.entries(next)) {
      if (typeof entry === 'string') {
        if (AGENT_KEYS.has(key) && isTuiAgent(entry)) {
          into.add(entry)
        }
      } else if (typeof entry === 'object' && entry !== null) {
        waiting.push(entry)
      }
    }
  }
}

export async function readAgentsInUse(store: RuntimeStore): Promise<Set<string>> {
  const settings = store.getSettings()
  const inUse = new Set<string>()
  if (settings.defaultTuiAgent && settings.defaultTuiAgent !== 'blank') {
    inUse.add(settings.defaultTuiAgent)
  }
  for (const [agent, command] of Object.entries(settings.agentCmdOverrides ?? {})) {
    if (command.trim()) {
      inUse.add(agent)
    }
  }
  for (const [agent, env] of Object.entries(settings.agentDefaultEnv ?? {})) {
    if (Object.keys(env).some((name) => /KEY|TOKEN|BASE_URL/.test(name))) {
      inUse.add(agent)
    }
  }
  if (settings.geminiCliOAuthEnabled) {
    inUse.add('gemini')
  }
  collectNamedAgents(
    [
      store.getBotsIncludingPending?.() ?? store.getBots?.(),
      store.listAutomations?.(),
      store.getRepos(),
      Object.values(store.getAllWorktreeMeta()),
      store.getFolderWorkspaces?.(),
      settings.sourceControlAi,
      settings.commitMessageAi,
      settings.terminalQuickCommands,
      store.getWorkspaceSession?.(),
      ...(store.getWorkspaceSessionHostIds?.() ?? []).map((hostId) =>
        store.getWorkspaceSession?.(hostId)
      )
    ],
    inUse
  )
  for (const signIns of await Promise.all([
    readSavedAiProviderSignIns(settings),
    readOwnAiProviderSignIns()
  ])) {
    for (const [agent, signedIn] of signIns) {
      if (signedIn !== false) {
        inUse.add(agent)
      }
    }
  }
  return inUse
}
