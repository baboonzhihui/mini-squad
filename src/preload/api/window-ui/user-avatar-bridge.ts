import { ipcRenderer } from 'electron'
import type { PreloadApi } from '../../api-types'

export const userAvatarApi = {
  read: () => ipcRenderer.invoke('userAvatar:read'),
  save: (png) => ipcRenderer.invoke('userAvatar:save', png),
  remove: () => ipcRenderer.invoke('userAvatar:remove')
} satisfies PreloadApi['userAvatar']
