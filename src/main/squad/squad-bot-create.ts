// Makes a bot from what a card or a role template says of it: SOUL.md, skills and engine.
import { join } from 'node:path'
import { mascotAvatar } from '../../shared/bot-avatar'
import type { Bot } from '../../shared/bot-types'
import { botTemplate } from '../../shared/bots/bot-templates'
import type { SquadBotDefinition } from '../../shared/bots/squad-bot-definition'
import type { BotOwnSkillSeed } from '../../shared/rpc-contract/bots-lifecycle-params'
import { botHomeFolder, botsRootFolder, localBotHomeFilesystem } from '../bots/bot-home'
import { assertSquadAgentEnabled } from '../bots/bot-group-agent-enabled'
import { applyBotOwnSkillFiles, applyBotOwnSkills } from '../bots/bot-own-skill-package'
import { createBotFromTemplate } from '../bots/bot-template-create'
import { BOT_TEMPLATE_SKILL_TEXT } from '../bots/bot-template-skill-text'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { botShareCreateDeps } from '../runtime/rpc/methods/bots-share-create-deps'

type SkillOwner = Pick<SquadBotDefinition, 'name' | 'purpose' | 'watches' | 'does' | 'reports'>

/** Skills Orca ships keep their authored text; any other restates the bot's job as a starting point. */
export function squadSkillMarkdown(bot: SkillOwner, skill: string): string {
  const shipped = Object.entries(BOT_TEMPLATE_SKILL_TEXT).find(([name]) => name === skill)?.[1]
  if (shipped) {
    return shipped
  }
  const sections = [
    ['核心职责', bot.does],
    ['关注范围', bot.watches],
    ['汇报方式', bot.reports]
  ].flatMap(([title, text]) => (text ? [`## ${title}\n\n${text}`] : []))
  const description = JSON.stringify((bot.does ?? bot.purpose).slice(0, 200))
  return `---\nname: ${skill}\ndescription: ${description}\n---\n\n${[
    `# ${bot.name} · ${skill}`,
    bot.purpose,
    ...sections
  ].join('\n\n')}\n`
}

function skillSeeds(bot: SkillOwner, skills: readonly string[]): BotOwnSkillSeed[] {
  return skills.map((name) => ({ name, content: squadSkillMarkdown(bot, name) }))
}

/** `notes` are the owner's own words about the job, kept whole in SOUL.md. */
export async function createSquadBot(
  runtime: OrcaRuntimeService,
  definition: SquadBotDefinition,
  from: { templateId?: string; notes?: string } = {}
): Promise<Bot> {
  assertSquadAgentEnabled(runtime, definition.agent)
  const deps = botShareCreateDeps(runtime)
  const { name, handle, purpose, watches, does, reports, skills, agent, model, mascot } = definition
  const template = botTemplate(from.templateId)
  const input = {
    name,
    agent,
    ...(model ? { launch: { model } } : {}),
    ...(mascot ? { avatar: mascotAvatar(mascot) } : {}),
    seed: {
      purpose,
      ...(watches ? { watches } : {}),
      ...(does ? { does } : {}),
      ...(reports ? { reports } : {}),
      ...(template ? { templateId: template.id } : {})
    },
    squad: true as const,
    skipKickoff: true as const
  }
  const origin = handle ? { handle } : {}
  let bot: Bot
  if (template) {
    bot = await createBotFromTemplate(
      deps,
      { ...input, fromTemplate: { id: template.id, skills: [...skills] } },
      origin
    )
    const packaged = new Set<string>(template.skills)
    bot = await applyBotOwnSkillFiles(
      deps,
      bot,
      skillSeeds(
        definition,
        skills.filter((skill) => !packaged.has(skill))
      )
    )
  } else {
    bot = await runtime.bots.create(input, origin)
    bot = skills.length ? await applyBotOwnSkills(deps, bot, skillSeeds(definition, skills)) : bot
  }
  if (from.notes) {
    const path = join(botHomeFolder(bot, botsRootFolder()), 'SOUL.md')
    const soul = (await localBotHomeFilesystem.readText(path)) ?? ''
    await localBotHomeFilesystem.replaceText(
      path,
      soul,
      `${soul.trimEnd()}\n\n## 职责补充\n\n${from.notes}\n`
    )
  }
  await runtime.bots.endFirstRun(bot.id).catch((error: unknown) => {
    console.warn('[squad-manager] ending first run for created bot failed:', error)
  })
  return bot
}
