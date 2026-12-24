import { expect, it } from 'vitest'
import type { AgentJournalTypedBy } from '../../shared/agent-session/journal/agent-journal-typed-by'
import type { RpcContext } from '../runtime/rpc/core'
import { assertGroupQueuedMessageAllowed } from './bot-group-delivery'
import type { BotGroupRuntime } from './bot-group-runtime'
import { isBotGroupOwnerCaller } from './bot-group-session-access'

const MEMBER = 'bot-group-member-1'

it.each<[string, Pick<RpcContext, 'caller' | 'callerScope'>, boolean]>([
  ["the app's own window", { caller: { kind: 'desktop' } }, true],
  ['a paired device', { caller: { kind: 'paired-device', deviceId: 'd1' } }, true],
  [
    'an agent on a paired device',
    { caller: { kind: 'paired-device', deviceId: 'd1', agent: true } },
    false
  ],
  ['a local command line', { caller: { kind: 'local-cli' } }, false],
  ['no known caller', {}, false]
])('lets only a person send past the room: %s', (_name, context, allowed) => {
  expect(isBotGroupOwnerCaller(context)).toBe(allowed)
})

it.each<[string, AgentJournalTypedBy | undefined, boolean, boolean]>([
  ['typed at the app', { by: 'host' }, true, true],
  ['typed on a device', { by: 'device', deviceId: 'd1' }, true, true],
  ['sent by an agent', { by: 'agent' }, true, false],
  ['of unknown origin', undefined, true, false],
  ['for a bot that left the group', { by: 'host' }, false, false]
])(
  'hands over a queued card no room post stands behind only when %s',
  (_name, typedBy, isMember, allowed) => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the check reads only these two lookups.
    const groups = {
      store: { operationMessage: () => null, memberOf: () => (isMember ? {} : null) }
    } as unknown as BotGroupRuntime
    const check = () =>
      assertGroupQueuedMessageAllowed(groups, MEMBER, 'card-1', typedBy ? { typedBy } : {})
    if (allowed) {
      expect(check).not.toThrow()
    } else {
      expect(check).toThrow()
    }
  }
)
