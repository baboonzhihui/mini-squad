import { expect, it } from 'vitest'
import { squadModelId } from './squad-model-names'

const gemini = [
  { id: 'gemini-4-neon', label: 'Gemini Neon' },
  { id: 'gemini-helium', label: 'Gemini Helium' },
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' }
]
const openCode = ['opencode', 'opencode-go'].flatMap((provider) => {
  const name = provider === 'opencode' ? 'OpenCode API' : 'OpenCode Go'
  return [
    { id: `${provider}/deepseek-v4.1-flash`, label: `${name} / DeepSeek V4.1 Flash 1214` },
    { id: `${provider}/deepseek-v4.1-flash-fast`, label: `${name} / DeepSeek V4.1 Flash 1214 Fast` }
  ]
})

it('turns the name an owner says into the id its engine starts on', () => {
  expect(squadModelId('Gemini Helium', gemini)).toEqual({ id: 'gemini-helium' })
  expect(squadModelId('gemini-helium', gemini)).toEqual({ id: 'gemini-helium' })
  expect(squadModelId('helium', gemini)).toEqual({ id: 'gemini-helium' })
  expect(squadModelId('OpenCode Go DeepSeek 4.1 Flash', openCode)).toEqual({
    id: 'opencode-go/deepseek-v4.1-flash'
  })
})

it('never picks one of several, and never invents one', () => {
  expect(squadModelId('DeepSeek 4.1 Flash', openCode)).toMatchObject({
    issue: { like: [openCode[0].label, openCode[2].label, openCode[1].label] }
  })
  expect(squadModelId('Gemini Xenon', gemini)).toEqual({
    issue: { model: 'Gemini Xenon', like: ['Gemini Neon', 'Gemini Helium'] }
  })
  // An id the engine takes but does not list.
  expect(squadModelId('claude-sonnet-4-5-20250929', gemini)).toEqual({
    id: 'claude-sonnet-4-5-20250929'
  })
})
