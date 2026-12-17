// Custom role skills: SKILL.md files applied to a new bot's own `skills/` folder, delete-on-failure.
import type { Bot } from '../../shared/bot-types'
import { BOT_OWN_SKILLS_FOLDER } from '../../shared/bots/bot-package'
import type { BotOwnSkillSeed } from '../../shared/rpc-contract/bots-lifecycle-params'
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
