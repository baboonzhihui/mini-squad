// Global squad role library: built-in roles are read-only; custom roles live in
// `<userData>/mini-squad/ROLES/<id>.md` with YAML frontmatter and a Markdown responsibilities body.
import { lstat, mkdir, readdir, readFile, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import {
  SQUAD_BUILTIN_ROLE_PROFILES,
  builtinSquadRoleProfile,
  isBuiltinSquadRoleId,
  SquadRoleIdSchema,
  SquadRoleProfileInputSchema,
  SquadRoleProfileSchema,
  type SquadRoleProfile
} from '../../shared/bots/squad-role-profile'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { durableWriteTempPath, writeFileDurable } from '../filesystem/durable-file-write'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import {
  SQUAD_ROLE_FILE_MAX_BYTES,
  isSafeSquadRoleId,
  parseSquadRoleMarkdown,
  serializeSquadRoleMarkdown,
  squadRoleFilePath
} from './squad-role-markdown'

export {
  SQUAD_ROLE_FILE_MAX_BYTES,
  isSafeSquadRoleId,
  parseSquadRoleMarkdown,
  serializeSquadRoleMarkdown,
  squadRoleFilePath
} from './squad-role-markdown'

export const SQUAD_ROLES_FOLDER = 'mini-squad/ROLES'
export const SQUAD_ROLE_CUSTOM_MAX = 256
export const SQUAD_ROLE_LIBRARY_MAX_TOTAL_BYTES = 2 * 1024 * 1024

const roleWrites = new Map<string, Promise<void>>()

export function defaultSquadRolesRoot(): string {
  return join(getProfileUserDataPath(), 'mini-squad', 'ROLES')
}

function errnoCode(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error
    ? ((error as { code?: unknown }).code as string | undefined)
    : undefined
}

async function lstatOrNull(path: string): Promise<Awaited<ReturnType<typeof lstat>> | null> {
  try {
    return await lstat(path)
  } catch (error) {
    if (errnoCode(error) === 'ENOENT') {
      return null
    }
    throw new Error('无法访问角色库，请检查目录权限后重试')
  }
}

async function assertRealDirectory(root: string): Promise<boolean> {
  const info = await lstatOrNull(resolve(root))
  if (!info) {
    return false
  }
  if (info.isSymbolicLink()) {
    throw new Error('角色库目录不能是符号链接')
  }
  if (!info.isDirectory()) {
    throw new Error('角色库路径不是目录')
  }
  return true
}

type RoleFile = { role: SquadRoleProfile; bytes: number }

export class SquadRoleLibrary {
  constructor(private readonly root: string = defaultSquadRolesRoot()) {}

  list(): Promise<SquadRoleProfile[]> {
    return this.listCustom().then((custom) => [...SQUAD_BUILTIN_ROLE_PROFILES, ...custom])
  }

  async get(id: string): Promise<SquadRoleProfile | null> {
    const builtin = builtinSquadRoleProfile(id)
    if (builtin) {
      return builtin
    }
    const path = squadRoleFilePath(this.root, id)
    if (!path) {
      return null
    }
    return (await this.readRoleFile(path, id))?.role ?? null
  }

  save(input: unknown): Promise<SquadRoleProfile> {
    return runKeyedSerializedOperation(roleWrites, resolve(this.root), async () => {
      const parsed = SquadRoleProfileInputSchema.safeParse(input)
      if (!parsed.success) {
        const first = parsed.error.issues[0]
        const path = first?.path.length ? `${first.path.join('.')}: ` : ''
        throw new Error(`角色定义无效：${path}${first?.message ?? '格式不正确'}`)
      }
      const id = parsed.data.id
      if (isBuiltinSquadRoleId(id)) {
        throw new Error(`内置角色只读，不能修改：${id}`)
      }
      const path = squadRoleFilePath(this.root, id)
      if (!path) {
        throw new Error('非法角色 id')
      }
      await assertRealDirectory(this.root)
      const existing = await lstatOrNull(path)
      if (existing && (existing.isSymbolicLink() || !existing.isFile())) {
        throw new Error('角色文件不能是符号链接或目录')
      }
      const custom = await this.listCustom()
      if (!custom.some((role) => role.id === id) && custom.length >= SQUAD_ROLE_CUSTOM_MAX) {
        throw new Error(`自定义角色数量已达上限（${SQUAD_ROLE_CUSTOM_MAX}）`)
      }
      const role: SquadRoleProfile = { ...parsed.data, source: 'custom' }
      const validated = SquadRoleProfileSchema.parse(role)
      const markdown = serializeSquadRoleMarkdown(validated)
      const bytes = Buffer.byteLength(markdown, 'utf8')
      if (bytes > SQUAD_ROLE_FILE_MAX_BYTES) {
        throw new Error('角色内容过长')
      }
      const othersBytes = await this.customFileBytes(id)
      if (othersBytes + bytes > SQUAD_ROLE_LIBRARY_MAX_TOTAL_BYTES) {
        throw new Error('角色库总大小已达上限')
      }
      try {
        await mkdir(this.root, { recursive: true })
        await assertRealDirectory(this.root)
        await writeFileDurable(durableWriteTempPath(path), path, markdown)
      } catch (error) {
        if (
          error instanceof Error &&
          (error.message === '角色库目录不能是符号链接' || error.message === '角色库路径不是目录')
        ) {
          throw error
        }
        throw new Error('写入角色库失败，请检查磁盘权限后重试')
      }
      return validated
    })
  }

  delete(id: string): Promise<{ ok: true }> {
    return runKeyedSerializedOperation(roleWrites, resolve(this.root), async () => {
      const parsedId = SquadRoleIdSchema.safeParse(id)
      if (!parsedId.success) {
        throw new Error('非法角色 id')
      }
      if (isBuiltinSquadRoleId(id)) {
        throw new Error(`内置角色只读，不能删除：${id}`)
      }
      const path = squadRoleFilePath(this.root, id)
      if (!path) {
        throw new Error('非法角色 id')
      }
      const info = await lstatOrNull(path)
      if (!info) {
        return { ok: true }
      }
      if (info.isSymbolicLink() || !info.isFile()) {
        throw new Error('只能删除角色库中的普通角色文件')
      }
      try {
        await unlink(path)
      } catch (error) {
        if (errnoCode(error) !== 'ENOENT') {
          throw new Error('删除角色失败，请检查磁盘权限后重试')
        }
      }
      return { ok: true }
    })
  }

  private async listCustom(): Promise<SquadRoleProfile[]> {
    if (!(await assertRealDirectory(this.root))) {
      return []
    }
    let names: string[]
    try {
      const entries = await readdir(this.root, { withFileTypes: true })
      names = entries
        .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
        .map((entry) => entry.name)
        .filter((name) => {
          const id = name.slice(0, -3)
          return !isBuiltinSquadRoleId(id) && isSafeSquadRoleId(id)
        })
        .sort((a, b) => a.localeCompare(b))
        .slice(0, SQUAD_ROLE_CUSTOM_MAX)
    } catch {
      throw new Error('读取角色库失败，请检查目录权限后重试')
    }
    const roles: SquadRoleProfile[] = []
    let totalBytes = 0
    for (const name of names) {
      const id = name.slice(0, -3)
      const path = squadRoleFilePath(this.root, id)
      if (!path) {
        continue
      }
      const entry = await this.readRoleFile(path, id)
      if (!entry) {
        continue
      }
      if (totalBytes + entry.bytes > SQUAD_ROLE_LIBRARY_MAX_TOTAL_BYTES) {
        break
      }
      totalBytes += entry.bytes
      roles.push(entry.role)
    }
    return roles
  }

  private async customFileBytes(excludeId: string): Promise<number> {
    let entries
    try {
      entries = await readdir(this.root, { withFileTypes: true })
    } catch (error) {
      if (errnoCode(error) === 'ENOENT') {
        return 0
      }
      throw new Error('读取角色库失败，请检查目录权限后重试')
    }
    let total = 0
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) {
        continue
      }
      const id = entry.name.slice(0, -3)
      if (id === excludeId || !isSafeSquadRoleId(id) || isBuiltinSquadRoleId(id)) {
        continue
      }
      const info = await lstatOrNull(join(this.root, entry.name))
      if (info?.isFile() && !info.isSymbolicLink()) {
        total += Number(info.size)
      }
    }
    return total
  }

  private async readRoleFile(path: string, id: string): Promise<RoleFile | null> {
    try {
      const info = await lstatOrNull(path)
      if (
        !info ||
        info.isSymbolicLink() ||
        !info.isFile() ||
        info.size > SQUAD_ROLE_FILE_MAX_BYTES
      ) {
        return null
      }
      const text = await readFile(path, 'utf8')
      const role = parseSquadRoleMarkdown(text, id)
      return role ? { role, bytes: Buffer.byteLength(text, 'utf8') } : null
    } catch {
      return null
    }
  }
}

export function defaultSquadRoleLibrary(): SquadRoleLibrary {
  return new SquadRoleLibrary()
}
