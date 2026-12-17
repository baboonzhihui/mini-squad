// Custom role skills: SKILL.md files applied to a new bot's own `skills/` folder, delete-on-failure.
import { join } from 'node:path'
import type { Bot } from '../../shared/bot-types'
import { BOT_OWN_SKILLS_FOLDER } from '../../shared/bots/bot-package'
import type { BotOwnSkillSeed } from '../../shared/rpc-contract/bots-lifecycle-params'
import { botHomeFolder } from './bot-home'
import {
  applyBotPackage,
  type BotPackageApply,
  type BotPackageApplyDeps
} from './bot-package-apply'

export function botOwnSkillsPackage(skills: readonly BotOwnSkillSeed[]): BotPackageApply {
  return {
    files: skills.map((skill) => ({
      to: `${BOT_OWN_SKILLS_FOLDER}/${skill.name}/SKILL.md`,
      text: skill.content
    })),
    tools: [],
    schedules: [],
    setup: {
      connectors: [],
      toolsToSignIn: [],
      schedulesOff: [],
      eventsSuggested: []
    }
  }
}

export function applyBotOwnSkills(
  deps: BotPackageApplyDeps,
  bot: Bot,
  skills: readonly BotOwnSkillSeed[]
): Promise<Bot> {
  return applyBotPackage(deps, bot, botOwnSkillsPackage(skills))
}

/** Adds extra SKILL.md files to an already-packaged bot without overwriting its template setup note. */
export async function applyBotOwnSkillFiles(
  deps: BotPackageApplyDeps,
  bot: Bot,
  skills: readonly BotOwnSkillSeed[]
): Promise<Bot> {
  if (skills.length === 0) {
    return bot
  }
  try {
    const home = botHomeFolder(bot, deps.botsRoot())
    for (const skill of skills) {
      const target = join(home, ...`${BOT_OWN_SKILLS_FOLDER}/${skill.name}/SKILL.md`.split('/'))
      await deps.filesystem.makeDirectory(join(target, '..'))
      await deps.filesystem.writeText(target, skill.content)
    }
    return bot
  } catch (error) {
    await deps.bots.delete({ botId: bot.id, deleteFolder: true }).catch((cleanup: unknown) => {
      const why = (value: unknown) => (value instanceof Error ? value.message : String(value))
      throw new Error(
        `${why(error)} Orca couldn't remove the partly made bot "${bot.name}" (${why(cleanup)}). Delete it from Bots to try again.`,
        { cause: error }
      )
    })
    throw error
  }
}
