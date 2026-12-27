import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { normalizeUserAvatar } from '../../shared/user-avatar'
import { renameWithWindowsRetry } from '../filesystem/windows-rename-retry'
import { getCanonicalUserDataPath } from '../persistence/loading-store/user-data-path'

export function userAvatarFolder(): string {
  return join(getCanonicalUserDataPath(), 'user-avatar')
}

function versionOf(png: Uint8Array): string {
  return createHash('sha256').update(png).digest('hex').slice(0, 32)
}

function fileOf(folder: string, version: string): string {
  return join(folder, `${version}.png`)
}

/** Base64 of the stored picture, or null when it is missing or its bytes are no longer the ones saved. */
export async function readUserAvatarFile(
  stored: unknown,
  folder = userAvatarFolder()
): Promise<string | null> {
  const version = normalizeUserAvatar(stored)
  const png = version ? await readFile(fileOf(folder, version)).catch(() => null) : null
  return png && versionOf(png) === version ? png.toString('base64') : null
}

export async function writeUserAvatarFile(
  png: Uint8Array,
  folder = userAvatarFolder()
): Promise<string> {
  const version = versionOf(png)
  await mkdir(folder, { recursive: true })
  const staging = join(folder, `${randomUUID()}.tmp`)
  try {
    await writeFile(staging, png)
    await renameWithWindowsRetry(staging, fileOf(folder, version))
  } finally {
    await rm(staging, { force: true }).catch(() => {})
  }
  return version
}

/** Best effort: a file left behind is never read again. */
export async function removeUserAvatarFile(
  stored: unknown,
  folder = userAvatarFolder()
): Promise<void> {
  const version = normalizeUserAvatar(stored)
  if (version) {
    await rm(fileOf(folder, version), { force: true }).catch(() => {})
  }
}
