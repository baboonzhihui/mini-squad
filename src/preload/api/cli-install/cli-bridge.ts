import { ipcRenderer } from 'electron'
import type { ClaudeCodeConnection } from '../../../shared/ai-access/claude-code-connection'
import type { CliInstallStatus } from '../../../shared/cli/cli-install-types'
import type { PreloadApi } from '../../api-types'

export const cliApi = {
  getInstallStatus: (): Promise<CliInstallStatus> => ipcRenderer.invoke('cli:getInstallStatus'),
  install: (): Promise<CliInstallStatus> => ipcRenderer.invoke('cli:install'),
  remove: (): Promise<CliInstallStatus> => ipcRenderer.invoke('cli:remove'),
  getClaudeCodeConnection: (): Promise<ClaudeCodeConnection> =>
    ipcRenderer.invoke('cli:getClaudeCodeConnection'),
  setClaudeCodeConnection: (connect: boolean): Promise<ClaudeCodeConnection> =>
    ipcRenderer.invoke('cli:setClaudeCodeConnection', connect),
  getWslInstallStatus: (args?: {
    distro?: string | null
    wakeWslDistro?: boolean
  }): Promise<CliInstallStatus> => ipcRenderer.invoke('cli:getWslInstallStatus', args),
  installWsl: (args?: { distro?: string | null }): Promise<CliInstallStatus> =>
    ipcRenderer.invoke('cli:installWsl', args),
  removeWsl: (args?: { distro?: string | null }): Promise<CliInstallStatus> =>
    ipcRenderer.invoke('cli:removeWsl', args)
} satisfies PreloadApi['cli']
