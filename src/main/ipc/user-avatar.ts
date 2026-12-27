import { ipcMain, nativeImage } from 'electron'
import type { Store } from '../persistence/loading-store/store'
import { USER_AVATAR_SIZE, type UserAvatarSaveResult } from '../../shared/user-avatar'
import { readUserAvatarFile } from '../user-avatar/user-avatar-file'
import { removeUserAvatar, saveUserAvatar } from '../user-avatar/user-avatar-save'
import type { IpcHandleRegistrar } from './lazy-ipc-handle-group'

// Re-encoding drops any metadata or trailing payload the picture carried.
function reencodeUserAvatar(png: Buffer): Uint8Array | null {
  const image = nativeImage.createFromBuffer(png)
  return image.isEmpty()
    ? null
    : image.resize({ width: USER_AVATAR_SIZE, height: USER_AVATAR_SIZE, quality: 'best' }).toPNG()
}

export function registerUserAvatarHandlers(store: Store, ipc: IpcHandleRegistrar = ipcMain): void {
  ipc.handle('userAvatar:read', (): Promise<string | null> =>
    readUserAvatarFile(store.getSettings().userAvatar)
  )
  ipc.handle('userAvatar:save', (_event, png: unknown): Promise<UserAvatarSaveResult> =>
    saveUserAvatar(store, png, reencodeUserAvatar)
  )
  ipc.handle('userAvatar:remove', (): Promise<void> => removeUserAvatar(store))
}
