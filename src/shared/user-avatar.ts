// The picture this computer's user shows beside their own messages in group chats.

/** Drawn at 24 to 64 px, so 256 stays sharp on dense screens and small over a phone's link. */
export const USER_AVATAR_SIZE = 256

const VERSION = /^[0-9a-f]{32}$/

/** The stored picture's version, which also names its file; anything else reads as no picture. */
export function normalizeUserAvatar(value: unknown): string | null {
  return typeof value === 'string' && VERSION.test(value) ? value : null
}

export type UserAvatarSaveResult = { ok: true } | { ok: false; code: 'invalid' | 'saveFailed' }

/** `png` is base64, null for none, and left out when the caller already holds this version. */
export type UserAvatarRead = { version: string | null; png?: string | null }
