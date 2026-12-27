import * as z from 'zod'
import type { UserAvatarRead } from '../../../src/shared/user-avatar'
import { defineHostQuery, useHostQuery } from '../query/host-query'
import { settingsSignal } from '../query/settings-query-signal'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { bindDeferredRpcOperation, defineRpcOperation } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

const userAvatarRead = bindDeferredRpcOperation(
  defineRpcOperation({
    name: 'userAvatar.read-or-skip',
    method: 'userAvatar.read',
    acceptance: 'success-result-or-skip',
    barrier: 'after-caller-barrier',
    read: rpcResultVariant(
      'user-avatar',
      z.object({ version: z.string().nullable(), png: z.string().nullable().optional() })
    )
  })
)

const NO_INPUT = {}
const PAIRED_COMPUTER = { exec: 'local' } as const

const userAvatarQuery = defineHostQuery({
  family: 'settings.userAvatar',
  staleTime: 0,
  refetchOnWindowFocus: true,
  signal: settingsSignal(['userAvatar']),
  fetch: async (
    client,
    _target,
    _input: typeof NO_INPUT,
    previous: UserAvatarRead | undefined
  ): Promise<UserAvatarRead> => {
    const known = previous?.png ? (previous.version ?? undefined) : undefined
    const reply = userAvatarRead.interpret(
      await userAvatarRead.request(client, known ? { known } : {})
    )
    if (!reply.accepted) {
      return previous ?? { version: null, png: null }
    }
    return reply.value.png === undefined && previous ? previous : reply.value
  }
})

/** The picture of the paired computer's user, whose messages these are on any server it relays. */
export function useMobileUserAvatar(paired: { hostId: string; client: RpcClient }): string | null {
  const { data } = useHostQuery(userAvatarQuery, paired, PAIRED_COMPUTER, NO_INPUT)
  return data?.png ? `data:image/png;base64,${data.png}` : null
}
