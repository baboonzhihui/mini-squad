import { homedir } from 'node:os'
import { join } from 'node:path'
import { getDefaultSettings } from '../../../shared/orca-profiles/constants'
import { expect, it } from 'vitest'
import {
  normalizeLoadedWorkspaceDirSetting,
  stripRetiredGlobalSettings
} from './terminal-settings-migrations'

it("drops only an Antigravity Command whose program is Orca's deleted agy copy", () => {
  const orcaCopies = [
    '/Users/me/Library/Application\\ Support/orca/agent-runtimes/agy/1.5.16/agy',
    '"/home/me/.config/orca/agent-runtimes/agy/1.5.16/agy" --verbose',
    'NO_COLOR=1 /home/me/.config/orca/agent-runtimes/agy/1.5.16/agy',
    '& "C:\\Users\\me\\AppData\\Roaming\\orca\\agent-runtimes\\agy\\1.5.16\\agy.exe"'
  ]
  for (const antigravity of orcaCopies) {
    const stored = {
      agentCmdOverrides: { antigravity, claude: '/opt/claude' },
      antigravityManagedAgyEnabled: false,
      antigravityUsageEnabled: false,
      experimentalTerminalAttention: true,
      experimentalRustTerminalHost: true
    }
    expect(stripRetiredGlobalSettings(stored)).toEqual({
      agentCmdOverrides: { claude: '/opt/claude' }
    })
  }
  for (const antigravity of [
    '/Users/me/.local/bin/agy',
    'agy --log-file /tmp/agent-runtimes/agy/1.5.16/agy'
  ]) {
    const own = { agentCmdOverrides: { antigravity } }
    expect(stripRetiredGlobalSettings(own)).toEqual(own)
  }
})

it('drops the retired first-bot card skip flag and keeps Enable bots as saved', () => {
  for (const botsEnabled of [true, false]) {
    const stored = { botsEnabled, botsOnboardingCardHidden: true }
    expect(stripRetiredGlobalSettings(stored)).toEqual({ botsEnabled })
  }
})

it('keeps old checkouts discoverable when changing the default workspace root once', () => {
  const defaults = getDefaultSettings(homedir())
  const oldRoot = join(homedir(), 'orca', 'workspaces')
  const original = { workspaceDir: oldRoot, nestWorkspaces: false }
  const migrated = normalizeLoadedWorkspaceDirSetting(original, defaults)
  expect(migrated.workspaceDir).toBe(join(homedir(), 'squad', 'workspaces'))
  expect(migrated.workspaceDirHistory).toEqual([{ path: oldRoot, nestWorkspaces: false }])
  expect(normalizeLoadedWorkspaceDirSetting(migrated, defaults)).toEqual(migrated)
  const chosenAgain = { ...original, squadWorkspaceDirApplied: true }
  expect(normalizeLoadedWorkspaceDirSetting(chosenAgain, defaults)).toEqual(chosenAgain)
  const custom = { workspaceDir: join(homedir(), 'dev', 'workspaces') }
  expect(normalizeLoadedWorkspaceDirSetting(custom, defaults)).toEqual(custom)
})
