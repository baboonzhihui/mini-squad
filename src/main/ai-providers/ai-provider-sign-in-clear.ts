// Forgets the logins and keys Squad keeps for a provider. The provider's own command line stays signed in.
import type { TuiAgent } from '../../shared/agent-launch/catalog/tui-agent'
import type { ManagedDataAccountProvider } from '../../shared/agent-accounts/managed-account-types'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

async function clearDataAccounts(
  runtime: OrcaRuntimeService,
  provider: ManagedDataAccountProvider
): Promise<void> {
  const { getManagedDataAccountService } = await import('../managed-data-accounts/service')
  for (const { id } of getManagedDataAccountService().list(provider).accounts) {
    await runtime.removeDataAccount(provider, id)
  }
}

async function clearAntigravity(): Promise<void> {
  const [{ getAntigravityAccountService }, { clearAntigravityChatApiKey }] = await Promise.all([
    import('../antigravity/native-account-host'),
    import('../antigravity/antigravity-chat-api-key-store')
  ])
  await clearAntigravityChatApiKey()
  const accounts = await getAntigravityAccountService({ runtime: 'host' })
  for (const { id } of (await accounts.listAccounts()).accounts) {
    await accounts.removeAccount(id)
  }
}

export async function clearSavedAiProviderSignIn(
  runtime: OrcaRuntimeService,
  id: TuiAgent
): Promise<void> {
  const store = runtime.requireStore()
  const rateLimits = runtime.getUsageRateLimits()
  const clear: Partial<Record<TuiAgent, () => Promise<void>>> = {
    claude: async () => {
      for (const account of store.getSettings().claudeManagedAccounts ?? []) {
        await runtime.removeClaudeAccount(account.id)
      }
    },
    codex: async () => {
      for (const account of store.getSettings().codexManagedAccounts ?? []) {
        await runtime.removeCodexAccount(account.id)
      }
    },
    antigravity: clearAntigravity,
    opencode: async () => {
      await (await import('../opencode/accounts/opencode-go-api-key-store')).clearOpenCodeGoApiKey()
      store.updateSettings?.({ opencodeSessionCookie: '' }, { notifyListeners: true })
      await clearDataAccounts(runtime, 'opencode')
    },
    devin: () => clearDataAccounts(runtime, 'devin'),
    'minimax-code': async () => {
      const commands = await import('../minimax/minimax-credential-commands')
      await commands.clearMiniMaxApiKeyCredential(rateLimits)
      await commands.clearMiniMaxSessionCookieCredential(rateLimits)
    },
    dsh: async () => {
      const commands = await import('../deepseek/deepseek-credential-commands')
      await commands.clearDeepSeekApiKeyCredential(rateLimits)
    },
    zcode: async () => {
      const commands = await import('../zcode/zcode-plan-credential-commands')
      await commands.forgetZcodePlanApiKey(rateLimits)
    }
  }
  await clear[id]?.()
}
