import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../ipc/lazy-ipc-handle-group'
import type { Store } from '../persistence/loading-store/store'
import type { StatsCollector } from '../stats/collector'

export class StarNagService {
  constructor(_store: Store, _stats: StatsCollector) {}

  start(): void {
    // Disabled in mini-squad (DR-10): never nag users to star upstream Orca.
  }

  stop(): void {}

  registerIpcHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
    ipc.handle('star-nag:dismiss', () => {})
    ipc.handle('star-nag:later', () => {})
    ipc.handle('star-nag:complete', () => {})
    ipc.handle('star-nag:disable', () => {})
    ipc.handle('star-nag:openWeb', () => {})
    ipc.handle('star-nag:starOrca', () => false)
    ipc.handle('star-nag:forceShow', () => {})
    ipc.handle('star-nag:agentValueMoment', () => ({ ready: false }))
    ipc.handle('star-nag:showAgentValueMoment', () => {})
    ipc.handle('star-nag:onboardingCompleted', () => {})
  }
}
