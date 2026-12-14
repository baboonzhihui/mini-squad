import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import {
  type BitbucketConnectResult,
  type BitbucketConnectionStatus,
  bitbucketConnectFailure
} from '../../../shared/bitbucket/bitbucket-credentials'

const DISCONNECTED_BITBUCKET_STATUS: BitbucketConnectionStatus = {
  configured: false,
  credentialProtection: null,
  source: 'none',
  account: null,
  authMode: null,
  email: null,
  baseUrl: null
}

export function registerBitbucketHandlers(ipc: IpcHandleRegistrar): void {
  ipc.handle('bitbucket:connect', async (): Promise<BitbucketConnectResult> =>
    bitbucketConnectFailure('invalidInput')
  )

  ipc.handle('bitbucket:disconnect', async (): Promise<void> => {})

  ipc.handle(
    'bitbucket:status',
    async (): Promise<BitbucketConnectionStatus> => DISCONNECTED_BITBUCKET_STATUS
  )
}
