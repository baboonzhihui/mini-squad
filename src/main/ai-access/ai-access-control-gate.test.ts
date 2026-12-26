import { afterEach, expect, it } from 'vitest'
import { RpcDispatcher } from '../runtime/rpc/dispatcher'
import { AI_ACCESS_METHODS } from '../runtime/rpc/methods/ai-access/ai-access'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { installAppWindowView, type AppWindowView } from './app-window-view'

const PARAMS: Record<string, unknown> = {
  'aiAccess.act': { action: { kind: 'key', keys: 'Enter' } },
  'aiAccess.group': { action: { kind: 'read', group: 'any' } },
  'aiAccess.stopChat': { id: 'any' },
  'aiAccess.seed': { projectIds: [] },
  'aiAccess.waitForText': { text: 'any' }
}

const reached: string[] = []

function installWindow(state: { enabled: boolean; canAct: boolean }): void {
  const view: AppWindowView = {
    isEnabled: () => state.enabled,
    noteActed: () => void reached.push('noteActed'),
    status: () => ({
      version: '0',
      testInstance: false,
      canAct: state.canAct,
      window: { open: true, width: 1, height: 1, visible: true },
      location: null
    }),
    screenshot: async () => ({ data: '', width: 1, height: 1 }),
    snapshot: async () => ({ text: '', truncated: false, location: null }),
    activity: () => ({ navigation: [], errors: [] }),
    waitForText: async () => true,
    act: async () => {
      reached.push('act')
      return { navigation: [], errors: [], location: null }
    }
  }
  installAppWindowView(view)
}

async function answering(): Promise<string[]> {
  const dispatcher = new RpcDispatcher({
    runtime: new OrcaRuntimeService(null),
    methods: AI_ACCESS_METHODS
  })
  const answered: string[] = []
  for (const { name } of AI_ACCESS_METHODS) {
    const response = await dispatcher.dispatch({
      id: name,
      authToken: 'test',
      method: name,
      params: PARAMS[name] ?? {}
    })
    if (response.ok) {
      answered.push(name)
    }
  }
  return answered.sort()
}

afterEach(() => {
  installAppWindowView(null)
  reached.length = 0
})

it('only looks at the Squad in use until its owner lets an AI operate it', async () => {
  installWindow({ enabled: true, canAct: false })
  expect(await answering()).toEqual([
    'aiAccess.activity',
    'aiAccess.screenshot',
    'aiAccess.snapshot',
    'aiAccess.status',
    'aiAccess.waitForText'
  ])
  expect(reached).toEqual([])
})

it('answers nothing once AI access is off, whatever was allowed before', async () => {
  installWindow({ enabled: false, canAct: true })
  expect(await answering()).toEqual([])
  expect(reached).toEqual([])
})
