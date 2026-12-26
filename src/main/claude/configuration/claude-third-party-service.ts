// Where Claude Code really sends its requests: its settings or environment can point it at another
// company's service, which uses no Claude subscription.
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import type { ClaudeThirdPartyService } from '../../../shared/bots/claude-third-party-service'
import { defaultClaudeConfigDir } from '../structured/launch/claude-config-dir-pin'

function text(record: unknown, key: string): string | null {
  const value =
    record && typeof record === 'object'
      ? Object.getOwnPropertyDescriptor(record, key)?.value
      : undefined
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

/** Null on Anthropic's own endpoint. Only the host name leaves this function, never a key or path. */
export function claudeThirdPartyServiceOf(
  settings: unknown,
  env: Readonly<NodeJS.ProcessEnv>
): ClaudeThirdPartyService | null {
  const configured =
    settings && typeof settings === 'object'
      ? Object.getOwnPropertyDescriptor(settings, 'env')?.value
      : undefined
  const endpoint = text(configured, 'ANTHROPIC_BASE_URL') ?? text(env, 'ANTHROPIC_BASE_URL')
  const url = endpoint && URL.canParse(endpoint) ? new URL(endpoint) : null
  if (!url || url.hostname === 'anthropic.com' || url.hostname.endsWith('.anthropic.com')) {
    return null
  }
  return {
    host: url.hostname,
    model:
      text(configured, 'ANTHROPIC_MODEL') ?? text(env, 'ANTHROPIC_MODEL') ?? text(settings, 'model')
  }
}

export async function readClaudeThirdPartyService(
  env: NodeJS.ProcessEnv = process.env
): Promise<ClaudeThirdPartyService | null> {
  const settings = await readFile(join(defaultClaudeConfigDir(env), 'settings.json'), 'utf8')
    .then((raw): unknown => JSON.parse(raw))
    .catch(() => null)
  return claudeThirdPartyServiceOf(settings, env)
}
