import { describe, expect, it, vi } from 'vitest'
import type { RuntimeClient } from '../runtime/client'
import { getBotTargetFlags } from './automation-bot-create'

describe('getBotTargetFlags', () => {
  it('rejects empty --runs-in and --results-to instead of falling back to defaults', async () => {
    const call = vi.fn()
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: getBotTargetFlags only calls client.call.
    const client = { call } as unknown as RuntimeClient

    await expect(
      getBotTargetFlags(
        new Map<string, string | boolean>([
          ['bot', 'ops-bot'],
          ['runs-in', '']
        ]),
        client,
        undefined,
        { dtstart: 0 }
      )
    ).rejects.toThrow('--runs-in must be new, chat or chat:<id>')

    await expect(
      getBotTargetFlags(
        new Map<string, string | boolean>([
          ['bot', 'ops-bot'],
          ['results-to', '']
        ]),
        client,
        undefined,
        { dtstart: 0 }
      )
    ).rejects.toThrow(
      '--results-to must be chat, thread, none, channel:<channel> or linear:<issue>'
    )

    expect(call).not.toHaveBeenCalled()
  })

  it('keeps default runsIn and resultsTo when --runs-in and --results-to are omitted', async () => {
    const call = vi.fn(async () => ({
      result: {
        bots: [{ id: 'bot-1', name: 'ops-bot', agent: 'claude' }],
        webhooks: false,
        threadReplies: false
      }
    }))
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: getBotTargetFlags only calls client.call.
    const client = { call } as unknown as RuntimeClient

    const resolved = await getBotTargetFlags(
      new Map<string, string | boolean>([['bot', 'ops-bot']]),
      client,
      undefined,
      { dtstart: 0 }
    )

    expect(resolved?.target).toEqual({ botId: 'bot-1', runsIn: 'new', resultsTo: 'chat' })
  })
})
