// Global squad role library: built-ins may be overridden per profile, custom roles live in
// `<userData>/mini-squad/ROLES/<id>.md`; built-in overrides use an unclaimable file prefix.
import { mkdir, readdir, unlink } from 'node:fs/promises'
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
  sameSquadRoleContent,
  serializeSquadRoleMarkdown,
  squadRoleFilePath,
  squadRoleOverrideFilePath
} from './squad-role-markdown'
import {
  errnoCode,
  listBuiltinSquadOverrides,
  lstatOrNull,
  readBuiltinSquadOverride,
  readSquadRoleFile,
  removeBuiltinSquadOverride
} from './squad-role-overrides'
import {
  assertSafeStorageDirectory,
  squadStorageLayout,
  type SquadStorageLayout
} from './squad-storage-path'

export {
  SQUAD_BUILTIN_OVERRIDE_PREFIX,
  SQUAD_ROLE_FILE_MAX_BYTES,
  isSafeSquadRoleId,
  parseSquadRoleMarkdown,
  serializeSquadRoleMarkdown,
  squadRoleFilePath,
  squadRoleOverrideFilePath
} from './squad-role-markdown'

export const SQUAD_ROLES_FOLDER = 'mini-squad/ROLES'
export const SQUAD_ROLE_CUSTOM_MAX = 256
export const SQUAD_ROLE_LIBRARY_MAX_TOTAL_BYTES = 2 * 1024 * 1024

const roleWrites = new Map<string, Promise<void>>()

export function defaultSquadRolesRoot(): string {
  return join(getProfileUserDataPath(), 'mini-squad', 'ROLES')
}

export class SquadRoleLibrary {
  private readonly layout: SquadStorageLayout

  constructor(private readonly root: string = defaultSquadRolesRoot()) {
    this.layout = squadStorageLayout(root, defaultSquadRolesRoot(), SQUAD_ROLES_FOLDER)
  }

  async list(): Promise<SquadRoleProfile[]> {
    const [custom, overrides] = await Promise.all([
      this.listCustom(),
      listBuiltinSquadOverrides(this.root, this.layout)
    ])
    return [...SQUAD_BUILTIN_ROLE_PROFILES.map((role) => overrides.get(role.id) ?? role), ...custom]
  }

  async get(id: string): Promise<SquadRoleProfile | null> {
    const builtin = builtinSquadRoleProfile(id)
    if (builtin) {
      return (await readBuiltinSquadOverride(this.root, this.layout, id)) ?? builtin
    }
    const path = squadRoleFilePath(this.root, id)
    if (!path || !(await assertSafeStorageDirectory(this.layout))) {
      return null
    }
    return (await readSquadRoleFile(path, id))?.role ?? null
  }

  save(input: unknown): Promise<SquadRoleProfile> {
    return runKeyedSerializedOperation(roleWrites, resolve(this.root), async () => {
      const role = this.parseInput(input)
      if (role.source === 'builtin') {
        const builtin = builtinSquadRoleProfile(role.id)
        if (builtin && sameSquadRoleContent(role, builtin)) {
          await removeBuiltinSquadOverride(this.root, this.layout, role.id)
          return builtin
        }
      }
      return this.writeRole(role)
    })
  }

  /** Proposal apply may add a new library role or match an identical one, but never overwrite a different role. */
  saveForApply(input: unknown): Promise<SquadRoleProfile> {
    return runKeyedSerializedOperation(roleWrites, resolve(this.root), async () => {
      const role = this.parseInput(input)
      if (role.source === 'builtin') {
        throw new Error('建队方案不能覆盖内置角色')
      }
      const path = squadRoleFilePath(this.root, role.id)
      if (!path) {
        throw new Error('非法角色 id')
      }
      if (!(await assertSafeStorageDirectory(this.layout))) {
        return this.writeRole(role)
      }
      const onDisk = await lstatOrNull(path)
      if (onDisk) {
        if (onDisk.isSymbolicLink() || !onDisk.isFile()) {
          throw new Error('角色文件不能是符号链接或目录')
        }
        const existing = (await readSquadRoleFile(path, role.id))?.role
        if (!existing) {
          throw new Error(
            `角色“${role.id}”已存在于角色库但无法读取，请通过角色库显式修复，或更换角色 id`
          )
        }
        if (!sameSquadRoleContent(existing, role)) {
          throw new Error(
            `角色“${role.id}”已存在且内容不同，不能由建队方案覆盖；请通过角色库显式编辑保存，或更换角色 id`
          )
        }
        return existing
      }
      return this.writeRole(role)
    })
  }

  private parseInput(input: unknown): SquadRoleProfile {
    const parsed = SquadRoleProfileInputSchema.safeParse(input)
    if (!parsed.success) {
      const first = parsed.error.issues[0]
      const path = first?.path.length ? `${first.path.join('.')}: ` : ''
      throw new Error(`角色定义无效：${path}${first?.message ?? '格式不正确'}`)
    }
    const source = isBuiltinSquadRoleId(parsed.data.id) ? 'builtin' : 'custom'
    const validated = SquadRoleProfileSchema.parse({ ...parsed.data, source })
    if (!validated.body) {
      const { body: _empty, ...withoutBody } = validated
      return withoutBody
    }
    return validated
  }

  private roleStoragePath(role: SquadRoleProfile): string | null {
    return role.source === 'builtin'
      ? squadRoleOverrideFilePath(this.root, role.id)
      : squadRoleFilePath(this.root, role.id)
  }

  private async writeRole(role: SquadRoleProfile): Promise<SquadRoleProfile> {
    const path = this.roleStoragePath(role)
    if (!path) {
      throw new Error('非法角色 id')
    }
    await assertSafeStorageDirectory(this.layout)
    const existing = await lstatOrNull(path)
    if (existing && (existing.isSymbolicLink() || !existing.isFile())) {
      throw new Error('角色文件不能是符号链接或目录')
    }
    if (role.source === 'custom') {
      const custom = await this.listCustom()
      if (!custom.some((entry) => entry.id === role.id) && custom.length >= SQUAD_ROLE_CUSTOM_MAX) {
        throw new Error(`自定义角色数量已达上限（${SQUAD_ROLE_CUSTOM_MAX}）`)
      }
    }
    const markdown = serializeSquadRoleMarkdown(role)
    const bytes = Buffer.byteLength(markdown, 'utf8')
    if (bytes > SQUAD_ROLE_FILE_MAX_BYTES) {
      throw new Error('角色内容过长')
    }
    const othersBytes = await this.customFileBytes(role.id)
    if (othersBytes + bytes > SQUAD_ROLE_LIBRARY_MAX_TOTAL_BYTES) {
      throw new Error('角色库总大小已达上限')
    }
    try {
      await mkdir(this.root, { recursive: true })
      await assertSafeStorageDirectory(this.layout)
      await writeFileDurable(durableWriteTempPath(path), path, markdown)
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message === '存储路径不能包含符号链接或目录联接' ||
          error.message === '存储目录无效' ||
          error.message === '存储目录越界' ||
          error.message === '无法验证存储目录，请检查权限后重试')
      ) {
        throw error
      }
      throw new Error('写入角色库失败，请检查磁盘权限后重试')
    }
    return role
  }

  delete(id: string): Promise<{ ok: true }> {
    return runKeyedSerializedOperation(roleWrites, resolve(this.root), async () => {
      const parsedId = SquadRoleIdSchema.safeParse(id)
      if (!parsedId.success) {
        throw new Error('非法角色 id')
      }
      if (isBuiltinSquadRoleId(id)) {
        throw new Error(`内置角色不能删除，只能恢复默认：${id}`)
      }
      const path = squadRoleFilePath(this.root, id)
      if (!path) {
        throw new Error('非法角色 id')
      }
      if (!(await assertSafeStorageDirectory(this.layout))) {
        return { ok: true }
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
    if (!(await assertSafeStorageDirectory(this.layout))) {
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
      const entry = await readSquadRoleFile(path, id)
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
}

export function defaultSquadRoleLibrary(): SquadRoleLibrary {
  return new SquadRoleLibrary()
}
