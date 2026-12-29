import { expect, it } from 'vitest'
import type { AgentPickerEntry } from './agent-launch-picker'
import { agentPickerSearchPattern, searchAgentPickerModels } from './agent-launch-picker-search'

const matched = (label: string, query: string) =>
  [...label.matchAll(agentPickerSearchPattern(query) ?? /$^/g)].map((match) => match[0])

it('highlights the words search matched, however the query is punctuated', () => {
  expect(matched('Opus 5.5', 'opus-5.5')).toEqual(['Opus', '5.5'])
  expect(matched('GPT-6.2-Sol', 'gpt 6.2')).toEqual(['GPT', '6.2'])
  expect(matched('Claude (a+b)', 'a+b')).toEqual(['a+b'])
  expect(agentPickerSearchPattern('  - ')).toBeNull()
})

it('finds a model by its version without the letters written onto it', () => {
  const entry: AgentPickerEntry = {
    agent: 'opencode',
    label: 'OpenCode',
    rows: [],
    surfaces: ['chat'],
    defaultSurface: 'chat',
    terminal: {},
    structured: {},
    catalog: {
      origin: 'probe',
      fetchedAt: 1,
      models: ['DeepSeek V4.1 Flash', 'DeepSeek V4 Pro', 'Qwen3.8 Max'].map((label) => ({
        id: label,
        label,
        isDefault: false,
        efforts: []
      }))
    },
    catalogRead: 'settled'
  }
  const found = (query: string) =>
    searchAgentPickerModels([entry], query).map(({ model }) => model.label)
  expect(found('deepseek 4.1 flash')).toEqual(['DeepSeek V4.1 Flash'])
  expect(found('deepseek v4.1')).toEqual(['DeepSeek V4.1 Flash'])
  expect(found('qwen 3.8')).toEqual(['Qwen3.8 Max'])
})
