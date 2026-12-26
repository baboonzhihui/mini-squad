import type { Bot } from '../../shared/bot-types'
import { botMemoryDate } from '../../shared/bot-memory-lines'
import { quickAddBotMemoryChange } from '../../shared/bot-memory-quick-add'
import type { SquadMemoryNote } from '../../shared/bots/squad-memory-note'
import { botHomeFolder } from '../bots/bot-home'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

/** Writes what the owner asked the manager to keep or drop; returns what the memory took. */
export async function keepSquadMemory(
  runtime: Pick<OrcaRuntimeService, 'bots'>,
  bot: Pick<Bot, 'id' | 'folder'>,
  note: SquadMemoryNote
): Promise<SquadMemoryNote> {
  const { memory } = runtime.bots
  const home = botHomeFolder(bot)
  const kept: SquadMemoryNote = { remember: [], forget: [] }
  try {
    for (const fact of note.forget) {
      if (await memory.forget(bot.id, home, fact, { kind: 'owner' })) {
        kept.forget.push(fact)
      }
    }
    for (const fact of note.remember) {
      await memory.change(
        bot.id,
        home,
        { kind: 'owner' },
        (file) => quickAddBotMemoryChange(file, fact, botMemoryDate(new Date())).change
      )
      kept.remember.push(fact)
    }
  } catch (error) {
    console.warn('[squad-manager] could not write its memory:', error)
  }
  return kept
}
