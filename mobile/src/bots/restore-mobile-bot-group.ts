import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { botFailureMessage } from './bot-failure-message'
import { groupRestore } from './bot-group-operations'

/** Takes a group out of Archived on its host; what went wrong, or null once it is back. */
export async function restoreMobileBotGroup(
  client: RpcClient,
  groupId: string
): Promise<string | null> {
  try {
    groupRestore.interpret(
      await groupRestore.request(client, { groupId }, { failWhenDisconnected: true })
    )
    return null
  } catch (error) {
    return botFailureMessage(error) ?? String(error)
  }
}
