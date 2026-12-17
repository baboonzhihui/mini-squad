// Confines Squad storage directories beneath their trusted base and rejects symlinks/junctions in the chain.
import { lstat, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'

export type SquadStorageLayout = {
  directory: string
  anchor: string
  expectedRelative: string
}

const cleanRelative = (value: string): string =>
  value
    .replaceAll('\\', '/')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase()

/** Default locations are anchored at userData and must stay exactly under `mini-squad/...`; test roots at their parent. */
export function squadStorageLayout(
  directory: string,
  defaultDirectory: string,
  defaultRelative: string
): SquadStorageLayout {
  const abs = resolve(directory)
  if (abs === resolve(defaultDirectory)) {
    return {
      directory: abs,
      anchor: resolve(getProfileUserDataPath()),
      expectedRelative: cleanRelative(defaultRelative)
    }
  }
  const anchor = dirname(abs)
  return { directory: abs, anchor, expectedRelative: cleanRelative(basename(abs)) }
}

export function squadStorageChild(layout: SquadStorageLayout, segment: string): SquadStorageLayout {
  return {
    directory: join(layout.directory, segment),
    anchor: layout.anchor,
    expectedRelative: `${layout.expectedRelative}/${segment}`.replace(/\/+/g, '/')
  }
}

function errnoCode(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error
    ? ((error as { code?: unknown }).code as string | undefined)
    : undefined
}

/** True when `layout.directory` exists as a real directory at the expected relative path. */
export async function assertSafeStorageDirectory(layout: SquadStorageLayout): Promise<boolean> {
  const dirAbs = resolve(layout.directory)
  const anchorAbs = resolve(layout.anchor)
  const relToAnchor = relative(anchorAbs, dirAbs)
  if (relToAnchor === '' || relToAnchor.startsWith('..') || isAbsolute(relToAnchor)) {
    throw new Error('存储目录越界')
  }
  const chain: string[] = []
  let current = dirAbs
  while (current !== anchorAbs) {
    chain.push(current)
    const parent = dirname(current)
    if (parent === current) {
      throw new Error('存储目录越界')
    }
    current = parent
  }
  let exists = false
  for (const segment of chain) {
    let info
    try {
      info = await lstat(segment)
    } catch (error) {
      if (errnoCode(error) === 'ENOENT') {
        continue
      }
      throw new Error('无法访问存储目录，请检查权限后重试')
    }
    if (info.isSymbolicLink()) {
      throw new Error('存储路径不能包含符号链接或目录联接')
    }
    if (segment === dirAbs) {
      if (!info.isDirectory()) {
        throw new Error('存储目录无效')
      }
      exists = true
    }
  }
  if (!exists) {
    return false
  }
  let realDir: string
  let realAnchor: string
  try {
    ;[realDir, realAnchor] = await Promise.all([realpath(dirAbs), realpath(anchorAbs)])
  } catch {
    throw new Error('无法验证存储目录，请检查权限后重试')
  }
  if (cleanRelative(relative(realAnchor, realDir)) !== cleanRelative(layout.expectedRelative)) {
    throw new Error('存储目录越界')
  }
  return true
}

export async function lstatRegularFileOrNull(
  path: string
): Promise<{ exists: false } | { exists: true; regular: boolean }> {
  try {
    const info = await lstat(path)
    return { exists: true, regular: info.isFile() && !info.isSymbolicLink() }
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') {
      return { exists: false }
    }
    throw new Error('无法访问存储文件，请检查权限后重试')
  }
}
