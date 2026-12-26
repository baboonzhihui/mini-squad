import { expect, it, vi } from 'vitest'
import { makeTestBot } from '../../../shared/bots/bot.test-fixture'
import { assertLookAroundMayCall } from './look-around-rpc-guard'

vi.mock('../../native-chat/agent-session-wire/host/structured-agent-session-registry', () => ({
  getStructuredAgentSessionHost: () => ({
    deps: {
      store: { getConversation: (id: string) => ({ location: { workspaceId: `folder:${id}` } }) }
    }
  })
}))

const bots = [
  makeTestBot({ id: 'manager', folderWorkspaceId: 'manager-home', systemRole: 'squad-manager' }),
  makeTestBot({ id: 'backend', folderWorkspaceId: 'backend-home' })
]
const call = (sessionId: string, method: string) => () =>
  assertLookAroundMayCall(
    { bots: { listAll: () => bots } },
    { method, orchestrationCompatibilityEvidence: { agentSessionId: sessionId } },
    undefined
  )

it("keeps the Squad manager's chat from messaging bots or handing out work", () => {
  for (const method of ['send', 'ask', 'reply', 'dispatch', 'workerStart']) {
    expect(call('manager-home', `orchestration.${method}`)).toThrow('only reads')
    expect(call('backend-home', `orchestration.${method}`)).not.toThrow()
  }
})
