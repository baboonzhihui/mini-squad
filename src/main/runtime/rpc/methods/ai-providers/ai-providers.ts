import {
  InstallAiProvider,
  UninstallAiProvider
} from '../../../../../shared/rpc-contract/ai-provider-params'
import {
  installAiProvider,
  readAiProviders,
  uninstallAiProvider
} from '../../../../ai-providers/ai-provider-service'
import { defineMethod } from '../../core'

export const AI_PROVIDER_METHODS = [
  defineMethod({
    name: 'aiProviders.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: (_params, { runtime }) => readAiProviders(runtime)
  }),
  defineMethod({
    name: 'aiProviders.install',
    permission: 'settings-write',
    share: 'not-shared',
    params: InstallAiProvider,
    handler: async ({ id, agent }, { runtime }) => {
      await installAiProvider(runtime, id, agent)
      return readAiProviders(runtime)
    }
  }),
  defineMethod({
    // It can forget saved logins, so it asks for what removing an account does.
    name: 'aiProviders.uninstall',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: UninstallAiProvider,
    handler: ({ id, clearSignIn }, { runtime }) =>
      uninstallAiProvider(runtime, id, clearSignIn === true)
  })
] as const
