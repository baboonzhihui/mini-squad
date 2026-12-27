import {
  AiAccessAct,
  AiAccessActivity,
  AiAccessEmpty,
  AiAccessGroup,
  AiAccessScreenshot,
  AiAccessSeed,
  AiAccessStopChat,
  AiAccessUsage,
  AiAccessWait
} from '../../../../../shared/rpc-contract/ai-access-params'
import {
  readAiGroupUsage,
  runAiGroupAction,
  stopAiChat
} from '../../../../ai-access/ai-team-control'
import {
  requireAppWindowView,
  requireControlledAppWindowView,
  requireTestAppWindowView
} from '../../../../ai-access/app-window-view'
import { seedTestInstance } from '../../../../ai-access/test-instance-seed'
import { defineMethod } from '../../core'

const DEFAULT_WAIT_MS = 10_000

export const AI_ACCESS_METHODS = [
  defineMethod({
    name: 'aiAccess.status',
    permission: 'desktop-control',
    share: 'not-shared',
    params: AiAccessEmpty,
    handler: () => requireAppWindowView().status()
  }),
  defineMethod({
    name: 'aiAccess.screenshot',
    permission: 'desktop-control',
    share: 'not-shared',
    params: AiAccessScreenshot,
    handler: ({ region }) => requireAppWindowView().screenshot(region)
  }),
  defineMethod({
    name: 'aiAccess.snapshot',
    permission: 'desktop-control',
    share: 'not-shared',
    params: AiAccessEmpty,
    handler: () => requireAppWindowView().snapshot()
  }),
  defineMethod({
    name: 'aiAccess.activity',
    permission: 'desktop-control',
    share: 'not-shared',
    params: AiAccessActivity,
    handler: ({ since }) => requireAppWindowView().activity(since)
  }),
  defineMethod({
    // Numbers its owner can see in Settings: looking is enough, operating isn't needed.
    name: 'aiAccess.usage',
    permission: 'desktop-control',
    share: 'not-shared',
    params: AiAccessUsage,
    handler: (query, { runtime }) => {
      requireAppWindowView()
      return readAiGroupUsage(runtime, query)
    }
  }),
  defineMethod({
    name: 'aiAccess.act',
    permission: 'desktop-control',
    share: 'not-shared',
    params: AiAccessAct,
    handler: ({ action }) => requireControlledAppWindowView().act(action)
  }),
  defineMethod({
    name: 'aiAccess.waitForText',
    permission: 'desktop-control',
    share: 'not-shared',
    params: AiAccessWait,
    handler: async ({ text, gone, timeoutMs }) => ({
      met: await requireAppWindowView().waitForText(
        text,
        gone === true,
        timeoutMs ?? DEFAULT_WAIT_MS
      )
    })
  }),
  defineMethod({
    // Groups answer only to their owner, who allowed this from the window.
    name: 'aiAccess.group',
    permission: 'desktop-control',
    share: 'not-shared',
    params: AiAccessGroup,
    handler: ({ action }, { runtime }) => {
      requireControlledAppWindowView().noteActed()
      return runAiGroupAction(runtime, action)
    }
  }),
  defineMethod({
    name: 'aiAccess.stopChat',
    permission: 'desktop-control',
    share: 'not-shared',
    params: AiAccessStopChat,
    handler: async ({ id }, { runtime }) => {
      requireControlledAppWindowView().noteActed()
      return stopAiChat(runtime, id)
    }
  }),
  defineMethod({
    name: 'aiAccess.seed',
    permission: 'desktop-control',
    share: 'not-shared',
    params: AiAccessSeed,
    handler: ({ projectIds }, { runtime }) => {
      requireTestAppWindowView()
      return seedTestInstance(runtime, projectIds)
    }
  })
]
