// Global squad role library: built-in roles are read-only; custom roles live in
// `<userData>/mini-squad/ROLES/<id>.md` with YAML frontmatter and a Markdown responsibilities body.
import { mkdir, readdir, readFile, unlink } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { parseDocument, stringify } from 'yaml'
import {
  SQUAD_BUILTIN_ROLE_PROFILES,
  builtinSquadRoleProfile,
  isBuiltinSquadRoleId,
  SquadRoleIdSchema,
  SquadRoleProfileInputSchema,
  SquadRoleProfileSchema,
  type SquadRoleProfile
} from '../../shared/bots/squad-role-profile'
import { durableWriteTempPath, writeFileDurable } from '../filesystem/durable-file-write'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'

export const SQUAD_ROLES_FOLDER = 'mini-squad/ROLES'
export const SQUAD_ROLE_FILE_MAX_BYTES = 64 * 1024
export const SQUAD_ROLE_CUSTOM_MAX = 256

export function defaultSquadRolesRoot(): string {
  return join(getProfileUserDataPath(), 'mini-squad', 'ROLES')
}

export function isSafeSquadRoleId(id: string): boolean {
  return SquadRoleIdSchema.safeParse(id).success
}

/** Resolves `<root>/<id>.md` only when id is valid and the target stays a direct child of root. */
export function squadRoleFilePath(root: string, id: string): string | null {
  if (!isSafeSquadRoleId(id)) {
    return null
  }
  const rootPath = resolve(root)
  const target = resolve(rootPath, `${id}.md`)
  const rel = relative(rootPath, target)
  if (rel !== `${id}.md` || rel.includes('..') || rel.includes('/') || rel.includes('\\')) {
    return null
  }
  return target
}

function splitRoleFrontmatter(text: string): { yamlText: string; body: string } | null {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!normalized.startsWith('---\n')) {
    return null
  }
  const lines = normalized.split('\n')
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---')
  if (end === -1) {
    return null
  }
  return {
    yamlText: lines.slice(1, end).join('\n'),
    body: lines
      .slice(end + 1)
      .join('\n')
      .trim()
  }
}

function parseYamlRecord(yamlText: string): Record<string, unknown> | null {
  try {
    const document = parseDocument(yamlText, {
      keepSourceTokens: false,
      merge: false,
      logLevel: 'silent',
      prettyErrors: false,
      uniqueKeys: true
    })
    if (document.errors.length > 0) {
      return null
    }
    const value: unknown = document.toJS({ maxAliasCount: 0 })
    return value !== null && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null
  } catch {
    return null
  }
}

/** Parses a role Markdown file; returns null for malformed, oversized or path-mismatched files. */
export function parseSquadRoleMarkdown(text: string, expectedId?: string): SquadRoleProfile | null {
  if (Buffer.byteLength(text, 'utf8') > SQUAD_ROLE_FILE_MAX_BYTES) {
    return null
  }
  const parts = splitRoleFrontmatter(text)
  if (!parts) {
    return null
  }
  const record = parseYamlRecord(parts.yamlText)
  if (!record) {
    return null
  }
  const parsed = SquadRoleProfileSchema.safeParse({
    ...record,
    source: 'custom',
    ...(parts.body ? { body: parts.body } : {})
  })
  if (!parsed.success) {
    return null
  }
  if (expectedId !== undefined && parsed.data.id !== expectedId) {
    return null
  }
  if (isBuiltinSquadRoleId(parsed.data.id)) {
    return null
  }
  return parsed.data
}

/** Serializes a role to frontmatter + body. YAML escaping keeps every field out of frontmatter syntax. */
export function serializeSquadRoleMarkdown(role: SquadRoleProfile): string {
  const data: Record<string, unknown> = {
    id: role.id,
    source: 'custom',
    name: role.name,
    handle: role.handle,
    purpose: role.purpose,
    ...(role.watches ? { watches: role.watches } : {}),
    ...(role.does ? { does: role.does } : {}),
    ...(role.reports ? { reports: role.reports } : {}),
    skills: role.skills,
    defaultAgent: role.defaultAgent,
    ...(role.mascot ? { mascot: role.mascot } : {}),
    ...(role.summary ? { summary: role.summary } : {})
  }
  const yamlText = stringify(data, { lineWidth: 0 }).trimEnd()
  const body = role.body?.trim()
  return `---\n${yamlText}\n---\n${body ? `\n${body}\n` : ''}`
}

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
    return this.readRoleFile(path, id)
  }

  async save(input: unknown): Promise<SquadRoleProfile> {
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
    const existing = await this.listCustom()
    if (!existing.some((role) => role.id === id) && existing.length >= SQUAD_ROLE_CUSTOM_MAX) {
      throw new Error(`自定义角色数量已达上限（${SQUAD_ROLE_CUSTOM_MAX}）`)
    }
    const role: SquadRoleProfile = { ...parsed.data, source: 'custom' }
    const validated = SquadRoleProfileSchema.parse(role)
    const markdown = serializeSquadRoleMarkdown(validated)
    if (Buffer.byteLength(markdown, 'utf8') > SQUAD_ROLE_FILE_MAX_BYTES) {
      throw new Error('角色内容过长')
    }
    await mkdir(this.root, { recursive: true })
    await writeFileDurable(durableWriteTempPath(path), path, markdown)
    return validated
  }

  async delete(id: string): Promise<{ ok: true }> {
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
    try {
      await unlink(path)
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? (error as { code?: unknown }).code
          : undefined
      if (code !== 'ENOENT') {
        throw error
      }
    }
    return { ok: true }
  }

  private async listCustom(): Promise<SquadRoleProfile[]> {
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
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? (error as { code?: unknown }).code
          : undefined
      if (code === 'ENOENT') {
        return []
      }
      throw error
    }
    const roles: SquadRoleProfile[] = []
    for (const name of names) {
      const id = name.slice(0, -3)
      const path = squadRoleFilePath(this.root, id)
      if (!path) {
        continue
      }
      const role = await this.readRoleFile(path, id)
      if (role) {
        roles.push(role)
      }
    }
    return roles
  }

  private async readRoleFile(path: string, id: string): Promise<SquadRoleProfile | null> {
    try {
      const text = await readFile(path, 'utf8')
      return parseSquadRoleMarkdown(text, id)
    } catch {
      return null
    }
  }
}

export function defaultSquadRoleLibrary(): SquadRoleLibrary {
  return new SquadRoleLibrary()
}
