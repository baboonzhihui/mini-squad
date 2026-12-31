// Whether a provider has a login or key on this host: what Squad saved for it, and what its own command
// line, config file or environment holds. Presence only; nothing here returns or writes a credential.
import { access, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { TuiAgent } from '../../shared/agent-launch/catalog/tui-agent'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'

/** What each check found; `null` when it could not tell. */
export type AiProviderSignIns = ReadonlyMap<TuiAgent, boolean | null>

export type SavedSignInSettings = Partial<
  Pick<GlobalSettings, 'claudeManagedAccounts' | 'codexManagedAccounts' | 'opencodeSessionCookie'>
>

type Check = () => Promise<boolean>

const exists: (path: string) => Promise<boolean> = (path) =>
  access(path).then(
    () => true,
    () => false
  )

async function fileMatches(path: string, pattern: RegExp): Promise<boolean> {
  return pattern.test(await readFile(path, 'utf8').catch(() => ''))
}

const envSet = (...names: string[]): boolean => names.some((name) => process.env[name]?.trim())

async function any(...checks: (boolean | Promise<boolean>)[]): Promise<boolean> {
  return (await Promise.all(checks.map((check) => Promise.resolve(check)))).some(Boolean)
}

async function runChecks(checks: Partial<Record<TuiAgent, Check>>): Promise<AiProviderSignIns> {
  const { AI_PROVIDERS } = await import('../../shared/ai-providers/ai-provider-catalog')
  const found = await Promise.all(
    AI_PROVIDERS.flatMap(({ id }) => {
      const check = checks[id]
      return check
        ? [
            check().then(
              (signedIn) => [id, signedIn] as const,
              (error: unknown) => {
                console.warn(`[ai-providers] could not check the ${id} sign-in`, error)
                return [id, null] as const
              }
            )
          ]
        : []
    })
  )
  return new Map(found)
}

/** Logins and keys Squad itself keeps, which uninstalling can clear. */
export function readSavedAiProviderSignIns(
  settings: SavedSignInSettings
): Promise<AiProviderSignIns> {
  const dataAccounts = async (provider: 'opencode' | 'devin'): Promise<boolean> => {
    const { getManagedDataAccountService } = await import('../managed-data-accounts/service')
    return getManagedDataAccountService().list(provider).accounts.length > 0
  }
  return runChecks({
    claude: async () => Boolean(settings.claudeManagedAccounts?.length),
    codex: async () => Boolean(settings.codexManagedAccounts?.length),
    antigravity: async () => {
      const [{ getAntigravityAccountVaultPath }, { hasAntigravityChatApiKey }] = await Promise.all([
        import('../antigravity/native-account-host'),
        import('../antigravity/antigravity-chat-api-key-store')
      ])
      return any(exists(getAntigravityAccountVaultPath()), hasAntigravityChatApiKey())
    },
    opencode: async () => {
      const { hasOpenCodeGoApiKey } = await import('../opencode/accounts/opencode-go-api-key-store')
      return any(
        Boolean(settings.opencodeSessionCookie?.trim()),
        hasOpenCodeGoApiKey(),
        dataAccounts('opencode')
      )
    },
    devin: () => dataAccounts('devin'),
    'minimax-code': async () => {
      const [{ hasMiniMaxApiKey }, { hasMiniMaxSessionCookie }] = await Promise.all([
        import('../minimax/minimax-api-key-store'),
        import('../minimax/minimax-cookie-store')
      ])
      return any(hasMiniMaxApiKey(), hasMiniMaxSessionCookie())
    },
    dsh: async () => (await import('../deepseek/deepseek-api-key-store')).hasSavedDeepSeekApiKey(),
    zcode: async () => (await import('../zcode/zcode-plan-api-key-store')).hasZcodePlanApiKey()
  })
}

/** Logins the agents' own command lines hold, and keys set in this computer's environment. */
export function readOwnAiProviderSignIns(
  only: ReadonlySet<string> | null = null
): Promise<AiProviderSignIns> {
  const home = homedir()
  const checks: Partial<Record<TuiAgent, Check>> = {
    claude: async () => {
      const config = process.env.CLAUDE_CONFIG_DIR?.trim() || join(home, '.claude')
      const known = await any(
        envSet('ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN'),
        fileMatches(join(home, '.claude.json'), /"(?:oauthAccount|primaryApiKey)"/),
        fileMatches(join(config, '.claude.json'), /"(?:oauthAccount|primaryApiKey)"/),
        // A relay or key set in Claude Code's own settings runs without any login.
        fileMatches(
          join(config, 'settings.json'),
          /"(?:apiKeyHelper|ANTHROPIC_[A-Z_]+|CLAUDE_CODE_USE_[A-Z]+)"/
        )
      )
      if (known) {
        return true
      }
      const { readClaudeOAuthCredentials } =
        await import('../rate-limits/providers/claude/claude-oauth-credentials')
      const login = await readClaudeOAuthCredentials()
      if (login.unavailable) {
        throw new Error('The Claude keychain item could not be read')
      }
      return Boolean(login.token || login.hasRefreshableCredentials || login.hasSubscriptionRecord)
    },
    codex: () => {
      const config = process.env.CODEX_HOME?.trim() || join(home, '.codex')
      return any(
        envSet('OPENAI_API_KEY', 'CODEX_API_KEY'),
        exists(join(config, 'auth.json')),
        fileMatches(
          join(config, 'config.toml'),
          /^\s*(?:model_provider|cli_auth_credentials_store)\s*=/m
        )
      )
    },
    antigravity: async () => {
      const { agyCredentialPresence } = await import('../antigravity/agy-credential-presence')
      const presence = await agyCredentialPresence(home, { trustKeyringFallbackMarker: false })
      // A locked keyring says nothing; agy's own folder says whether it was ever used here.
      return (
        presence === 'present' ||
        (presence !== 'absent' && (await exists(join(home, '.gemini', 'antigravity-cli'))))
      )
    },
    opencode: async () => {
      const [{ getOpenCodeAuthFilePath }, { listOpenCodeDatabases }] = await Promise.all([
        import('../rate-limits/providers/opencode-go/opencode-go-api-key-source'),
        import('../opencode-usage/opencode-database-discovery')
      ])
      const config = join(process.env.XDG_CONFIG_HOME?.trim() || join(home, '.config'), 'opencode')
      return any(
        envSet('OPENCODE_API_KEY', 'OPENCODE_AUTH_CONTENT'),
        fileMatches(getOpenCodeAuthFilePath(), /"type"/),
        fileMatches(join(config, 'opencode.json'), /"provider"/),
        fileMatches(join(config, 'opencode.jsonc'), /"provider"/),
        listOpenCodeDatabases().then((paths) => paths.length > 0)
      )
    },
    cursor: async () => {
      const { readCursorAuthSession } = await import('../rate-limits/providers/cursor/cursor-auth')
      return any(
        envSet('CURSOR_API_KEY'),
        readCursorAuthSession().then((read) => read.status !== 'missing')
      )
    },
    grok: async () => {
      const { readGrokAuthSessionAsync } = await import('../rate-limits/providers/grok/grok-auth')
      return any(
        envSet('XAI_API_KEY', 'GROK_API_KEY'),
        readGrokAuthSessionAsync().then((read) => read.status !== 'missing')
      )
    },
    copilot: async () => {
      const { readCopilotCliLogin } =
        await import('../rate-limits/providers/copilot/copilot-cli-config')
      return (await readCopilotCliLogin()) !== null
    },
    gemini: () =>
      any(
        envSet('GEMINI_API_KEY', 'GOOGLE_API_KEY'),
        exists(join(home, '.gemini', 'oauth_creds.json'))
      ),
    kimi: async () => {
      const { getHostKimiHome } = await import('../kimi/kimi-runtime-home')
      return any(
        envSet('KIMI_API_KEY', 'MOONSHOT_API_KEY'),
        exists(join(getHostKimiHome(), 'credentials'))
      )
    },
    zcode: () =>
      any(
        fileMatches(join(home, '.zcode', 'cli', 'config.json'), /"apiKey"\s*:\s*"[^"]/),
        exists(join(home, '.zcode', 'v2', 'credentials.json'))
      ),
    'minimax-code': async () => envSet('MINIMAX_API_KEY'),
    dsh: async () => envSet('DEEPSEEK_API_KEY')
  }
  return runChecks(
    only ? Object.fromEntries(Object.entries(checks).filter(([id]) => only.has(id))) : checks
  )
}
