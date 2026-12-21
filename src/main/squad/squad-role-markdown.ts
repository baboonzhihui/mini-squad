// Safe Markdown/YAML codec and path rules for the global Squad role library.
import { relative, resolve } from 'node:path'
import { parseDocument, stringify } from 'yaml'
import {
  builtinSquadRoleProfile,
  isBuiltinSquadRoleId,
  sameSquadRoleDefinition,
  SquadRoleIdSchema,
  SquadRoleProfileSchema,
  type SquadRoleProfile
} from '../../shared/bots/squad-role-profile'

export const SQUAD_ROLE_FILE_MAX_BYTES = 64 * 1024
export const SQUAD_BUILTIN_OVERRIDE_PREFIX = 'override__'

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

/** Built-in overrides live beside custom roles under a name custom role ids can never claim. */
export function squadRoleOverrideFilePath(root: string, id: string): string | null {
  if (!isBuiltinSquadRoleId(id)) {
    return null
  }
  const fileName = `${SQUAD_BUILTIN_OVERRIDE_PREFIX}${id}.md`
  const rootPath = resolve(root)
  const target = resolve(rootPath, fileName)
  const rel = relative(rootPath, target)
  if (rel !== fileName || rel.includes('..') || rel.includes('/') || rel.includes('\\')) {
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
export function parseSquadRoleMarkdown(
  text: string,
  expectedId?: string,
  options: { allowBuiltin?: boolean } = {}
): SquadRoleProfile | null {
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
  const allowBuiltin = options.allowBuiltin === true
  const parsed = SquadRoleProfileSchema.safeParse({
    ...record,
    source: allowBuiltin ? 'builtin' : 'custom',
    ...(parts.body ? { body: parts.body } : {})
  })
  if (!parsed.success) {
    return null
  }
  if (expectedId !== undefined && parsed.data.id !== expectedId) {
    return null
  }
  if (!allowBuiltin && isBuiltinSquadRoleId(parsed.data.id)) {
    return null
  }
  if (allowBuiltin && !isBuiltinSquadRoleId(parsed.data.id)) {
    return null
  }
  return parsed.data
}

/** Serializes a role to frontmatter + body. YAML escaping keeps every field out of frontmatter syntax. */
export function serializeSquadRoleMarkdown(role: SquadRoleProfile): string {
  const data: Record<string, unknown> = {
    id: role.id,
    source: role.source,
    name: role.name,
    handle: role.handle,
    purpose: role.purpose,
    ...(role.watches ? { watches: role.watches } : {}),
    ...(role.does ? { does: role.does } : {}),
    ...(role.reports ? { reports: role.reports } : {}),
    skills: role.skills,
    defaultAgent: role.defaultAgent,
    ...(role.defaultModel ? { defaultModel: role.defaultModel } : {}),
    ...(role.mascot ? { mascot: role.mascot } : {}),
    ...(role.summary ? { summary: role.summary } : {})
  }
  const yamlText = stringify(data, { lineWidth: 0 }).trimEnd()
  const body = role.body?.replace(/\r\n?/g, '\n').trim()
  return `---\n${yamlText}\n---\n${body ? `\n${body}\n` : ''}`
}

/** Canonical content equality used before an inline role may be persisted by proposal apply. */
export function sameSquadRoleContent(left: SquadRoleProfile, right: SquadRoleProfile): boolean {
  return sameSquadRoleDefinition(left, right)
}

export { builtinSquadRoleProfile }
