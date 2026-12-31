// Carries out the bot changes the owner confirmed on the manager's card, each with its own outcome.
import { join } from 'node:path'
import type { Bot } from '../../shared/bot-types'
import type { BotLaunch } from '../../shared/bots/bot-launch'
import type {
  SquadBotOperation,
  SquadBotOperationResult,
  SquadBotUpdate
} from '../../shared/bots/squad-bot-action'
import { BOT_OWN_SKILLS_FOLDER } from '../../shared/bots/bot-package'
import { soulDescription } from '../../shared/bot-soul'
import { type BotHomeFilesystem, botHomeFolder, localBotHomeFilesystem } from '../bots/bot-home'
import { assertSquadAgentEnabled } from '../bots/bot-group-agent-enabled'
import { linkBotOwnSkills } from '../bots/bot-own-skills'
import { deleteBotHandler } from '../runtime/rpc/methods/bots-delete-cleanup'
import { updateBot } from '../runtime/rpc/methods/bots-update'
import type { RpcContext } from '../runtime/rpc/core'
import { createSquadBot, squadSkillMarkdown } from './squad-bot-create'
import { publicSquadErrorText } from './squad-public-error'

export type SquadBotFiles = Pick<
  BotHomeFilesystem,
  'readText' | 'replaceText' | 'writeText' | 'makeDirectory' | 'removeTree'
>

/** Replaces SOUL.md only while it still reads as it did on the card. */
export async function replaceSquadBotSoul(
  fs: Pick<SquadBotFiles, 'readText' | 'replaceText'>,
  home: string,
  base: string,
  soul: string
): Promise<void> {
  const path = join(home, 'SOUL.md')
  const current = (await fs.readText(path)) ?? ''
  if (current !== base || !(await fs.replaceText(path, current, `${soul.trim()}\n`))) {
    throw new Error('它的职责说明刚被改过，没有覆盖。请重新生成一份')
  }
}

function nextLaunch(bot: Bot, { agent, model }: SquadBotUpdate): BotLaunch | null | undefined {
  if (model === undefined) {
    return undefined
  }
  // Options such as effort belong to the engine they were picked for.
  const options = agent === undefined || agent === bot.agent ? bot.launch?.options : undefined
  return model === null && !options
    ? null
    : { ...(model === null ? {} : { model }), ...(options ? { options } : {}) }
}

async function changeSkills(
  fs: SquadBotFiles,
  bot: Bot,
  home: string,
  { addSkills = [], removeSkills = [] }: SquadBotUpdate
): Promise<void> {
  if (addSkills.length + removeSkills.length === 0) {
    return
  }
  const purpose = soulDescription((await fs.readText(join(home, 'SOUL.md'))) ?? '') ?? bot.name
  for (const skill of addSkills) {
    const folder = join(home, BOT_OWN_SKILLS_FOLDER, skill)
    await fs.makeDirectory(folder)
    await fs.writeText(
      join(folder, 'SKILL.md'),
      squadSkillMarkdown({ name: bot.name, purpose }, skill),
      { exclusive: true }
    )
  }
  for (const skill of removeSkills) {
    await fs.removeTree(join(home, BOT_OWN_SKILLS_FOLDER, skill))
  }
  await linkBotOwnSkills(home, { agent: bot.agent })
}

async function applyOperation(
  context: RpcContext,
  operation: SquadBotOperation,
  soulBases: Readonly<Record<string, string>>
): Promise<{ botId: string; name: string }> {
  const { runtime } = context
  if (operation.action === 'create') {
    const created = await createSquadBot(runtime, operation.bot)
    return { botId: created.id, name: created.name }
  }
  const bot = runtime.bots.list().find((entry) => entry.id === operation.botId)
  if (!bot) {
    throw new Error('这个 Bot 已经不存在')
  }
  if (operation.action === 'delete') {
    await deleteBotHandler({ botId: bot.id }, runtime)
    return { botId: bot.id, name: bot.name }
  }
  if (operation.agent !== undefined) {
    assertSquadAgentEnabled(runtime, operation.agent)
  }
  const home = botHomeFolder(bot)
  if (operation.soul !== undefined) {
    const base = soulBases[bot.id]
    if (base === undefined) {
      throw new Error('没有读到它现在的职责说明，请稍后重试')
    }
    await replaceSquadBotSoul(localBotHomeFilesystem, home, base, operation.soul)
  }
  const launch = nextLaunch(bot, operation)
  const { name, agent } = operation
  const updated =
    name === undefined && agent === undefined && launch === undefined
      ? bot
      : (
          await updateBot(
            {
              botId: bot.id,
              updates: {
                ...(name === undefined ? {} : { name }),
                ...(agent === undefined ? {} : { agent }),
                ...(launch === undefined ? {} : { launch })
              }
            },
            context
          )
        ).bot
  await changeSkills(localBotHomeFilesystem, updated, home, operation)
  return { botId: bot.id, name: updated.name }
}

/** One that fails is reported and the rest still run, so the card keeps only what is left to do. */
export async function applySquadBotOperations(
  context: RpcContext,
  operations: readonly SquadBotOperation[],
  /** Each changed bot's SOUL.md as the owner saw it when confirming, by bot id. */
  soulBases: Readonly<Record<string, string>>
): Promise<SquadBotOperationResult[]> {
  context.runtime.bots.assertEnabled()
  const results: SquadBotOperationResult[] = []
  for (const operation of operations) {
    try {
      results.push({ ok: true, ...(await applyOperation(context, operation, soulBases)) })
    } catch (error) {
      results.push({ ok: false, error: publicSquadErrorText(error) })
    }
  }
  return results
}
