import type { ClaudeCodeConnection } from '../../../shared/ai-access/claude-code-connection'
import type { CliInstallStatus } from '../../../shared/cli/cli-install-types'

export type CliApi = {
  getInstallStatus: () => Promise<CliInstallStatus>
  install: () => Promise<CliInstallStatus>
  remove: () => Promise<CliInstallStatus>
  /** Whether this computer's Claude Code can use Squad; changed only from Settings. */
  getClaudeCodeConnection: () => Promise<ClaudeCodeConnection>
  setClaudeCodeConnection: (connect: boolean) => Promise<ClaudeCodeConnection>
  /** `wakeWslDistro`: a user act (the refresh button) that may start a stopped distro. */
  getWslInstallStatus: (args?: {
    distro?: string | null
    wakeWslDistro?: boolean
  }) => Promise<CliInstallStatus>
  installWsl: (args?: { distro?: string | null }) => Promise<CliInstallStatus>
  removeWsl: (args?: { distro?: string | null }) => Promise<CliInstallStatus>
}
