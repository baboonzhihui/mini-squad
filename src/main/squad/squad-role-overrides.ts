// Reads, lists and removes user overrides for built-in Squad roles.
import { lstat, readFile, unlink } from 'node:fs/promises'
import {
  SQUAD_BUILTIN_ROLE_PROFILES,
  isBuiltinSquadRoleId,
  type SquadRoleProfile
} from '../../shared/bots/squad-role-profile'
import {
  SQUAD_ROLE_FILE_MAX_BYTES,
  parseSquadRoleMarkdown,
  squadRoleOverrideFilePath
} from './squad-role-markdown'
import { assertSafeStorageDirectory, type SquadStorageLayout } from './squad-storage-path'

export type SquadRoleFile = { role: SquadRoleProfile; bytes: number }

export function errnoCode(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error
    ? ((error as { code?: unknown }).code as string | undefined)
    : undefined
}

export async function lstatOrNull(path: string): Promise<Awaited<ReturnType<typeof lstat>> | null> {
  try {
    return await lstat(path)
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') {
      return null
    }
    throw new Error('无法访问角色库，请检查目录权限后重试')
  }
}

export async function readSquadRoleFile(
  path: string,
  id: string,
  options: { allowBuiltin?: boolean } = {}
): Promise<SquadRoleFile | null> {
  try {
    const info = await lstatOrNull(path)
    if (!info || info.isSymbolicLink() || !info.isFile() || info.size > SQUAD_ROLE_FILE_MAX_BYTES) {
      return null
    }
    const text = await readFile(path, 'utf8')
    const role = parseSquadRoleMarkdown(text, id, options)
    return role ? { role, bytes: Buffer.byteLength(text, 'utf8') } : null
  } catch {
    return null
  }
}

export async function listBuiltinSquadOverrides(
  root: string,
  layout: SquadStorageLayout
): Promise<Map<string, SquadRoleProfile>> {
  const overrides = new Map<string, SquadRoleProfile>()
  if (!(await assertSafeStorageDirectory(layout))) {
    return overrides
  }
  for (const base of SQUAD_BUILTIN_ROLE_PROFILES) {
    const path = squadRoleOverrideFilePath(root, base.id)
    if (!path) {
      continue
    }
    const entry = await readSquadRoleFile(path, base.id, { allowBuiltin: true })
    if (entry) {
      overrides.set(base.id, entry.role)
    }
  }
  return overrides
}

export async function readBuiltinSquadOverride(
  root: string,
  layout: SquadStorageLayout,
  id: string
): Promise<SquadRoleProfile | null> {
  if (!isBuiltinSquadRoleId(id) || !(await assertSafeStorageDirectory(layout))) {
    return null
  }
  const path = squadRoleOverrideFilePath(root, id)
  if (!path) {
    return null
  }
  return (await readSquadRoleFile(path, id, { allowBuiltin: true }))?.role ?? null
}

export async function removeBuiltinSquadOverride(
  root: string,
  layout: SquadStorageLayout,
  id: string
): Promise<void> {
  if (!isBuiltinSquadRoleId(id)) {
    return
  }
  const path = squadRoleOverrideFilePath(root, id)
  if (!path || !(await assertSafeStorageDirectory(layout))) {
    return
  }
  const info = await lstatOrNull(path)
  if (!info) {
    return
  }
  if (info.isSymbolicLink() || !info.isFile()) {
    throw new Error('角色覆盖文件不能是符号链接或目录')
  }
  try {
    await unlink(path)
  } catch (error) {
    if (errnoCode(error) !== 'ENOENT') {
      throw new Error('恢复默认角色失败，请检查磁盘权限后重试')
    }
  }
}
