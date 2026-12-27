import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { isBotAvatarImage, MAX_BOT_AVATAR_BYTES } from '../../shared/bot-avatar'
import { normalizeUserAvatar, type UserAvatarSaveResult } from '../../shared/user-avatar'
import { removeUserAvatarFile, userAvatarFolder, writeUserAvatarFile } from './user-avatar-file'

type AvatarSettings = {
  getSettings: () => Pick<GlobalSettings, 'userAvatar'>
  updateSettings: (
    updates: Pick<GlobalSettings, 'userAvatar'>,
    options: { notifyListeners: true }
  ) => unknown
}

const MAX_BASE64_CHARS = Math.ceil(MAX_BOT_AVATAR_BYTES / 3) * 4

// Saves and removals share one setting, so they run one at a time.
let changes: Promise<unknown> = Promise.resolve()

function inTurn<T>(change: () => Promise<T>): Promise<T> {
  const result = changes.then(change)
  changes = result.catch(() => {})
  return result
}

async function replaceUserAvatar(
  settings: AvatarSettings,
  version: string | null,
  folder: string
): Promise<void> {
  const previous = normalizeUserAvatar(settings.getSettings().userAvatar)
  // The setting moves first, so it never names a file that is gone.
  settings.updateSettings({ userAvatar: version }, { notifyListeners: true })
  if (previous !== version) {
    await removeUserAvatarFile(previous, folder)
  }
}

/** Checks the window's cropped picture and stores this process's own re-encoded copy of it. */
export function saveUserAvatar(
  settings: AvatarSettings,
  base64: unknown,
  /** Null when the bytes don't decode. */
  reencode: (png: Buffer) => Uint8Array | null,
  folder = userAvatarFolder()
): Promise<UserAvatarSaveResult> {
  return inTurn(async () => {
    if (typeof base64 !== 'string' || base64.length > MAX_BASE64_CHARS) {
      return { ok: false, code: 'invalid' }
    }
    const png = Buffer.from(base64, 'base64')
    // The header is read before decoding, so a decompression bomb never reaches the native decoder.
    const stored = isBotAvatarImage(png) ? reencode(png) : null
    if (!stored) {
      return { ok: false, code: 'invalid' }
    }
    try {
      await replaceUserAvatar(settings, await writeUserAvatarFile(stored, folder), folder)
      return { ok: true }
    } catch (error) {
      console.warn('[user-avatar] failed to save the picture:', error)
      return { ok: false, code: 'saveFailed' }
    }
  })
}

export function removeUserAvatar(
  settings: AvatarSettings,
  folder = userAvatarFolder()
): Promise<void> {
  return inTurn(() => replaceUserAvatar(settings, null, folder))
}
