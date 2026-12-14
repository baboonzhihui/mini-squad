import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import type { GrokAccountStatus } from '../../../shared/agent-usage/rate-limits/rate-limit-types'

const SIGNED_OUT_GROK_ACCOUNT_STATUS: GrokAccountStatus = {
  signedIn: false,
  email: null,
  teamId: null,
  tokenFresh: false,
  error: null
}

export function registerGrokAccountHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
  ipc.handle('grokAccounts:getStatus', () => SIGNED_OUT_GROK_ACCOUNT_STATUS)
}
