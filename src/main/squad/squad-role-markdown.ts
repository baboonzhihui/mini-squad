// Safe Markdown/YAML codec and path rules for the global Squad role library.
import { relative, resolve } from 'node:path'
import { parseDocument, stringify } from 'yaml'
import {
  builtinSquadRoleProfile,
  isBuiltinSquadRoleId,
  SquadRoleIdSchema,
  SquadRoleProfileSchema,
  type SquadRoleProfile
} from '../../shared/bots/squad-role-profile'

export const SQUAD_ROLE_FILE_MAX_BYTES = 64 * 1024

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
      .replace(/\r\n?/g, '\n')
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
  const body = role.body?.replace(/\r\n?/g, '\n').trim()
  return `---\n${yamlText}\n---\n${body ? `\n${body}\n` : ''}`
}

/** Canonical content equality used before an inline role may be persisted by proposal apply. */
export function sameSquadRoleContent(left: SquadRoleProfile, right: SquadRoleProfile): boolean {
  const normalize = (role: SquadRoleProfile) => ({
    id: role.id,
    source: 'custom',
    name: role.name,
    handle: role.handle,
    purpose: role.purpose,
    watches: role.watches ?? null,
    does: role.does ?? null,
    reports: role.reports ?? null,
    skills: [...role.skills],
    defaultAgent: role.defaultAgent,
    mascot: role.mascot ?? null,
    summary: role.summary ?? null,
    body: role.body?.replace(/\r\n?/g, '\n').trim() || null
  })
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right))
}

export { builtinSquadRoleProfile }
