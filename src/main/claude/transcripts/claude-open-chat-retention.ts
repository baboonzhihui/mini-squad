import { lstat, lutimes, readdir, realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { activeProviderContext } from '../../../shared/agent-session/conversation-context/agent-session-provider-context'
import { agentSessionAccountHomePath } from '../../../shared/agent-session/lifecycle/accounts/agent-session-account-home'
import { isNativeLocalLocation } from '../../../shared/execution-host/execution-host'
import { isWslUncPath } from '../../../shared/file-access/wsl-paths'
import {
  getClaudeObservedConfigDirs,
  getClaudeProfileRouter
} from '../../claude-accounts/profiles/routing/claude-profile-installed-router'
import type { AgentSessionRecordStore } from '../../runtime/agent-session/records/agent-session-record-store'
import {
  absentOrRead,
  configAllowsRetention,
  systemAllowsRetention
} from '../configuration/claude-retention-settings'
import { defaultClaudeConfigDir } from '../structured/launch/claude-config-dir-pin'

const DAY = 86_400_000
type OpenChats = Pick<
  AgentSessionRecordStore,
  'listVisibleSessionIds' | 'listBackgroundSessionIds' | 'getRecord'
>

async function localSources() {
  const router = getClaudeProfileRouter()
  const userDir = router?.userConfigDir()
  return {
    allowed: await systemAllowsRetention(),
    homes: [
      defaultClaudeConfigDir({}),
      defaultClaudeConfigDir(),
      ...(userDir ? [userDir] : []),
      ...((await router?.accountHomesAsync({ strictErrors: true })) ?? []),
      ...(getClaudeObservedConfigDirs()?.list() ?? [])
    ]
  }
}

function openChats(store: OpenChats) {
  const homes = new Map<string, Set<string>>()
  const projects = new Set<string>()
  for (const id of [...store.listVisibleSessionIds(), ...store.listBackgroundSessionIds()]) {
    const record = store.getRecord(id)
    if (record?.provider !== 'claude' || !isNativeLocalLocation(record.location)) {
      continue
    }
    const { head } = activeProviderContext(record)
    if (!head || (record.launchDirectory && isWslUncPath(record.launchDirectory))) {
      continue
    }
    if (record.launchDirectory) {
      projects.add(join(record.launchDirectory, '.claude'))
    }
    for (const account of [record.accountHome, record.launchedAccount?.accountHome ?? null]) {
      const home = agentSessionAccountHomePath(account)
      if (home && isAbsolute(home) && !isWslUncPath(home)) {
        const files = homes.get(home) ?? new Set<string>()
        files.add(`${head.handle.nativeId}.jsonl`)
        homes.set(home, files)
      }
    }
  }
  return { homes, projects }
}

async function refreshOldFiles(folder: string, open: Set<string>, now: number): Promise<void> {
  const names = await readdir(folder)
  const threshold = now - 20 * DAY
  const due: { path: string; time: number }[] = []
  for (const name of names) {
    if (open.has(name)) {
      const path = join(folder, name)
      const info = await absentOrRead(lstat(path))
      if (info?.isFile() && info.nlink === 1 && info.mtimeMs < threshold) {
        due.push({ path, time: info.mtimeMs })
      }
    }
  }
  if (!due.length) {
    return
  }
  // Claude --continue picks the newest transcript. Keep recent files ahead of refreshed ones.
  let newest = 0
  for (const name of names) {
    if (name.endsWith('.jsonl')) {
      const info = await absentOrRead(lstat(join(folder, name)))
      if (info?.isFile()) {
        newest = Math.max(newest, info.mtimeMs)
      }
    }
  }
  let date = Math.min(now - 15 * DAY, newest >= threshold ? newest - 1000 : now)
  for (const { path, time } of due.sort((a, b) => b.time - a.time)) {
    const info = await absentOrRead(lstat(path))
    if (info?.isFile() && info.nlink === 1 && info.mtimeMs === time) {
      await lutimes(path, info.atime, new Date(date))
      date -= 1000
    }
  }
}

export async function keepOpenClaudeConversations(
  store: OpenChats,
  now = Date.now(),
  sources = localSources
): Promise<void> {
  const { homes, projects } = openChats(store)
  if (!homes.size) {
    return
  }
  const byRoot = new Map<string, Set<string>>()
  try {
    const policy = await sources()
    if (!policy.allowed) {
      return
    }
    for (const project of projects) {
      if (!(await configAllowsRetention(project))) {
        return
      }
    }
    // Account homes can share projects through a directory link. Check all policies before writing.
    for (const home of new Set([...homes.keys(), ...policy.homes])) {
      if (isWslUncPath(home)) {
        continue
      }
      const root = await absentOrRead(realpath(join(home, 'projects')))
      if (!root || isWslUncPath(root)) {
        continue
      }
      const files = homes.get(home)
      if (files || byRoot.has(root)) {
        if (!(await configAllowsRetention(home))) {
          return
        }
        const open = byRoot.get(root) ?? new Set<string>()
        files?.forEach((name) => open.add(name))
        byRoot.set(root, open)
      }
    }
  } catch {
    // Unknown policy must never extend retention.
    return
  }
  for (const [root, files] of byRoot) {
    for (const dir of await readdir(root, { withFileTypes: true }).catch(() => [])) {
      if (dir.isDirectory()) {
        await refreshOldFiles(join(root, dir.name), files, now).catch(() => {})
      }
    }
  }
}
