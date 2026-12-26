// The role templates earlier releases kept in `<userData>/mini-squad/ROLES`, read once so each can
// become a bot. The files are never changed: `<id>.md` is one the owner made, `override__<id>.md`
// the owner's edit of a built-in one.
import { lstat, readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseDocument } from 'yaml'
import {
  isBuiltinSquadRoleId,
  sameSquadRoleDefinition,
  SQUAD_BUILTIN_ROLE_PROFILES,
  SquadRoleProfileSchema,
  type SquadRoleProfile
} from '../../shared/bots/squad-role-profile'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import { assertSafeStorageDirectory, squadStorageLayout } from './squad-storage-path'

const FILE_MAX_BYTES = 64 * 1024
const FILES_MAX = 256
const OVERRIDE_PREFIX = 'override__'

export type SquadRoleTemplate = {
  role: SquadRoleProfile
  /** The owner made it, or changed a built-in one. */
  edited: boolean
}

export function defaultSquadRolesRoot(): string {
  return join(getProfileUserDataPath(), 'mini-squad', 'ROLES')
}

function parseRole(
  text: string,
  id: string,
  source: SquadRoleProfile['source']
): SquadRoleProfile | null {
  const parts = /^---\n([\s\S]*?)\n---(?:\n([\s\S]*))?$/.exec(
    text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  )
  if (!parts) {
    return null
  }
  const document = parseDocument(parts[1], { merge: false, logLevel: 'silent' })
  if (document.errors.length > 0) {
    return null
  }
  const fields: unknown = document.toJS({ maxAliasCount: 0 })
  const body = parts[2]?.trim()
  const parsed = SquadRoleProfileSchema.safeParse({
    ...(typeof fields === 'object' ? fields : {}),
    source,
    ...(body ? { body } : {})
  })
  return parsed.success && parsed.data.id === id ? parsed.data : null
}

async function readRole(
  path: string,
  id: string,
  source: SquadRoleProfile['source']
): Promise<SquadRoleProfile | null> {
  try {
    const info = await lstat(path)
    return info.isFile() && info.size <= FILE_MAX_BYTES
      ? parseRole(await readFile(path, 'utf8'), id, source)
      : null
  } catch {
    return null
  }
}

/** The owner's own templates first, then the built-in ones as the owner left them. */
export async function readSquadRoleTemplates(
  root: string = defaultSquadRolesRoot()
): Promise<SquadRoleTemplate[]> {
  const layout = squadStorageLayout(resolve(root), defaultSquadRolesRoot(), 'mini-squad/ROLES')
  const names = (await assertSafeStorageDirectory(layout)) ? await readdir(root) : []
  const custom: SquadRoleTemplate[] = []
  const overrides = new Map<string, SquadRoleProfile>()
  for (const name of names
    .filter((entry) => entry.endsWith('.md'))
    .sort()
    .slice(0, FILES_MAX)) {
    const override = name.startsWith(OVERRIDE_PREFIX)
    const id = name.slice(override ? OVERRIDE_PREFIX.length : 0, -'.md'.length)
    if (override !== isBuiltinSquadRoleId(id)) {
      continue
    }
    const role = await readRole(join(root, name), id, override ? 'builtin' : 'custom')
    if (role && override) {
      overrides.set(id, role)
    } else if (role) {
      custom.push({ role, edited: true })
    }
  }
  return [
    ...custom,
    ...SQUAD_BUILTIN_ROLE_PROFILES.map((builtin) => {
      const role = overrides.get(builtin.id) ?? builtin
      return { role, edited: !sameSquadRoleDefinition(role, builtin) }
    })
  ]
}
