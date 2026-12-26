import type { Bot } from '../../shared/bot-types'
import { botMemoryDate } from '../../shared/bot-memory-lines'
import { quickAddBotMemoryChange } from '../../shared/bot-memory-quick-add'
import type { SquadMemoryNote } from '../../shared/bots/squad-memory-note'
import { botHomeFolder } from '../bots/bot-home'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { updateSquadManagerProfile } from './squad-manager-session'
import { publicSquadErrorText } from './squad-public-error'

async function takeName(
  runtime: OrcaRuntimeService,
  name: string
): Promise<Pick<SquadMemoryNote, 'name' | 'nameError'>> {
  try {
    return { name: (await updateSquadManagerProfile(runtime, { name })).name }
  } catch (error) {
    return { nameError: publicSquadErrorText(error) }
  }
}

/** Writes what the owner asked the manager to keep or drop; returns what the memory took. */
export async function keepSquadMemory(
  runtime: OrcaRuntimeService,
  bot: Pick<Bot, 'id' | 'folder'>,
  note: SquadMemoryNote
): Promise<SquadMemoryNote> {
  const { memory } = runtime.bots
  const named = note.name === undefined ? {} : await takeName(runtime, note.name)
  const home = botHomeFolder(bot)
  const kept: SquadMemoryNote = { remember: [], forget: [], ...named }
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
