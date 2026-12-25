import {
  AiAccessAct,
  AiAccessActivity,
  AiAccessEmpty,
  AiAccessScreenshot,
  AiAccessSeed,
  AiAccessWait
} from '../../../../../shared/rpc-contract/ai-access-params'
import {
  requireAppWindowView,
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
    name: 'aiAccess.act',
    permission: 'desktop-control',
    share: 'not-shared',
    params: AiAccessAct,
    handler: ({ action }) => requireTestAppWindowView().act(action)
  }),
  defineMethod({
    name: 'aiAccess.waitForText',
    permission: 'desktop-control',
    share: 'not-shared',
    params: AiAccessWait,
    handler: async ({ text, gone, timeoutMs }) => ({
      met: await requireTestAppWindowView().waitForText(
        text,
        gone === true,
        timeoutMs ?? DEFAULT_WAIT_MS
      )
    })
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
