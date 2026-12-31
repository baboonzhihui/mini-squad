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
  switch (id) {
    case 'claude':
      for (const account of store.getSettings().claudeManagedAccounts ?? []) {
        await runtime.removeClaudeAccount(account.id)
      }
      return
    case 'codex':
      for (const account of store.getSettings().codexManagedAccounts ?? []) {
        await runtime.removeCodexAccount(account.id)
      }
      return
    case 'antigravity':
      return clearAntigravity()
    case 'opencode':
      await (await import('../opencode/accounts/opencode-go-api-key-store')).clearOpenCodeGoApiKey()
      store.updateSettings?.({ opencodeSessionCookie: '' }, { notifyListeners: true })
      return clearDataAccounts(runtime, 'opencode')
    case 'devin':
      return clearDataAccounts(runtime, 'devin')
    case 'minimax-code': {
      const commands = await import('../minimax/minimax-credential-commands')
      await commands.clearMiniMaxApiKeyCredential(rateLimits)
      await commands.clearMiniMaxSessionCookieCredential(rateLimits)
      return
    }
    case 'dsh':
      await (
        await import('../deepseek/deepseek-credential-commands')
      ).clearDeepSeekApiKeyCredential(rateLimits)
      return
    case 'zcode':
      await (
        await import('../zcode/zcode-plan-credential-commands')
      ).clearZcodePlanApiKeyCredential(rateLimits)
      break
    default:
  }
}
