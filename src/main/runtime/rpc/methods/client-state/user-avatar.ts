import { UserAvatarReadParams } from '../../../../../shared/rpc-contract/client-ui/user-avatar-params'
import { normalizeUserAvatar, type UserAvatarRead } from '../../../../../shared/user-avatar'
import { readUserAvatarFile } from '../../../../user-avatar/user-avatar-file'
import { defineMethod } from '../../core'

export const USER_AVATAR_METHODS = [
  defineMethod({
    name: 'userAvatar.read',
    permission: 'workspace',
    share: 'not-shared',
    params: UserAvatarReadParams,
    handler: async ({ known }, { runtime }): Promise<UserAvatarRead> => {
      const version = normalizeUserAvatar(runtime.requireStore().getSettings().userAvatar)
      return version !== null && version === known
        ? { version }
        : { version, png: await readUserAvatarFile(version) }
    }
  })
]
