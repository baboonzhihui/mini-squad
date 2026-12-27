import type { UserAvatarSaveResult } from '../../../shared/user-avatar'

export type UserAvatarApi = {
  /** Base64 PNG of the picture settings.userAvatar names, or null. */
  read: () => Promise<string | null>
  /** `png` is the square base64 PNG the window cropped. */
  save: (png: string) => Promise<UserAvatarSaveResult>
  remove: () => Promise<void>
}
