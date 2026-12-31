import { runProcess } from '@orca/process-host'
import { lstat, readFile, readdir, stat } from 'node:fs/promises'
import { homedir, userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { parseJsonWithoutByteOrderMark } from '../../../shared/text/byte-order-mark'
import { loadWindowsNativeRegistry } from '../../windows/windows-native-registry'
import { claudeManagedSettingsFile } from './claude-managed-settings-file'

function usesDefault(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  if ('cleanupPeriodDays' in value || 'policyHelper' in value || 'policyHelpers' in value) {
    return false
  }
  return (
    (!('settings' in value) || usesDefault(value.settings)) &&
    (!('Settings' in value) || usesDefault(value.Settings))
  )
}

export async function absentOrRead<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') {
      return null
    }
    throw error
  }
}

async function fileAllowsRetention(file: string): Promise<boolean> {
  if (!(await absentOrRead(lstat(file)))) {
    return true
  }
  const info = await stat(file)
  if (!info.isFile() || info.size > 4 * 1024 * 1024) {
    return false
  }
  const json = new TextDecoder('utf8', { fatal: true }).decode(await readFile(file))
  return usesDefault(parseJsonWithoutByteOrderMark(json))
}

export async function configAllowsRetention(dir: string): Promise<boolean> {
  for (const name of ['settings.json', 'settings.local.json', 'remote-settings.json']) {
    if (!(await fileAllowsRetention(join(dir, name)))) {
      return false
    }
  }
  return true
}

export async function managedFilesAllowRetention(file: string): Promise<boolean> {
  if (!(await fileAllowsRetention(file))) {
    return false
  }
  const folder = join(dirname(file), 'managed-settings.d')
  if (await absentOrRead(lstat(folder))) {
    for (const name of await readdir(folder)) {
      if (name.endsWith('.json') && !(await fileAllowsRetention(join(folder, name)))) {
        return false
      }
    }
  }
  return true
}

export async function systemAllowsRetention(): Promise<boolean> {
  if (!(await managedFilesAllowRetention(claudeManagedSettingsFile()))) {
    return false
  }
  if (process.platform === 'win32') {
    const registry = loadWindowsNativeRegistry()
    for (const root of [registry.HK.LM, registry.HK.CU]) {
      const key = registry.getRegistryKey(root, 'SOFTWARE\\Policies\\ClaudeCode')
      for (const [name, entry] of Object.entries(key ?? {})) {
        if (
          name.toLowerCase() === 'settings' &&
          (typeof entry?.value !== 'string' ||
            !usesDefault(parseJsonWithoutByteOrderMark(entry.value)))
        ) {
          return false
        }
      }
    }
  }
  if (process.platform === 'darwin') {
    const managed = '/Library/Managed Preferences'
    for (const dir of [
      managed,
      join(managed, userInfo().username),
      join(homedir(), 'Library/Managed Preferences')
    ]) {
      const file = join(dir, 'com.anthropic.claudecode.plist')
      if (await absentOrRead(lstat(file))) {
        const result = await runProcess({
          program: '/usr/bin/plutil',
          args: ['-convert', 'json', '-o', '-', file],
          timeoutMs: 3000
        })
        if (
          result.code !== 0 ||
          result.timedOut ||
          result.outputTruncated ||
          !usesDefault(parseJsonWithoutByteOrderMark(result.stdout))
        ) {
          return false
        }
      }
    }
  }
  return true
}
