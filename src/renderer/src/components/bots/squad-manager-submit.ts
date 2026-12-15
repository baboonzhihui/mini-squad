import type { Bot } from '../../../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { isBotMascotId, mascotAvatar } from '../../../../shared/bot-avatar'
import { proposalSeed } from '../../../../shared/bots/bot-proposal'
import { botTemplate } from '../../../../shared/bots/bot-templates'
import { createBot } from '@/lib/bot-catalog'
import type { Translate } from '@/i18n/use-translate'
import { translate } from '@/i18n/i18n'
import { makeUniqueSquadBotName, type RoleDraft, type SquadProposal } from './squad-manager-model'

/** Reuses an existing local employee for this role: by template first, then by name or handle. */
export function findReusableSquadBot(
  existingBots: readonly Bot[],
  role: Pick<RoleDraft, 'templateId' | 'name' | 'handle'>
): Bot | null {
  const local = existingBots.filter((bot) => bot.hostId === LOCAL_EXECUTION_HOST_ID)
  const byTemplate = local.find((bot) => bot.templateId === role.templateId)
  if (byTemplate) {
    return byTemplate
  }
  const names = new Set(
    [role.name, role.handle]
      .map((name) => name.trim().toLowerCase())
      .filter((name) => name.length > 0)
  )
  return local.find((bot) => names.has(bot.name.trim().toLowerCase())) ?? null
}

/** How a proposal row will be staffed: an existing employee reused, or a new one created. */
export function squadEmployeePlanLabel(
  existingBots: readonly Bot[],
  role: Pick<RoleDraft, 'templateId' | 'name' | 'handle'>,
  t: Translate
): string {
  const reusable = findReusableSquadBot(existingBots, role)
  return reusable
    ? t('bots.manager.reuseEmployee', 'Reuse @{{name}}', { name: reusable.name })
    : t('bots.manager.newEmployee', 'New employee')
}

/** Reuses existing employees and silently creates only the missing roles for a proposal. */
export async function createOrReuseSquadBots({
  proposal,
  existingBots,
  onProgress
}: {
  proposal: SquadProposal
  existingBots: readonly Bot[]
  onProgress: (text: string) => void
}): Promise<{ botIds: string[]; reused: number; created: number }> {
  const chosen = proposal.members.filter((member) => member.selected)
  const takenNames = new Set(existingBots.map((bot) => bot.name.toLowerCase()))
  const botIds: string[] = []
  let reused = 0
  let created = 0
  for (let index = 0; index < chosen.length; index += 1) {
    const role = chosen[index]!
    const existing = findReusableSquadBot(existingBots, role)
    if (existing) {
      botIds.push(existing.id)
      reused += 1
      onProgress(
        translate('bots.manager.reusingEmployee', 'Reusing @{{name}} ({{index}}/{{count}})…', {
          name: existing.name,
          index: index + 1,
          count: chosen.length
        })
      )
      continue
    }
    const uniqueName = makeUniqueSquadBotName(role.name || role.handle, takenNames)
    const template = botTemplate(role.templateId)
    onProgress(
      translate('bots.manager.creatingEmployee', 'Creating @{{name}} ({{index}}/{{count}})…', {
        name: uniqueName,
        index: index + 1,
        count: chosen.length
      })
    )
    const createdBot = await createBot(LOCAL_EXECUTION_HOST_ID, {
      name: uniqueName,
      agent: role.agent,
      skipKickoff: true,
      ...(proposal.projectId ? { projectId: proposal.projectId } : {}),
      ...(template && isBotMascotId(template.mascot)
        ? { avatar: mascotAvatar(template.mascot) }
        : {}),
      ...(template
        ? {
            seed: proposalSeed({
              purpose: template.line,
              watches: template.watches,
              does: template.does,
              reports: template.reports,
              templateId: template.id
            }),
            fromTemplate: { id: template.id, skills: [...template.skills] },
            templateNameShown: template.name
          }
        : {})
    })
    botIds.push(createdBot.id)
    created += 1
  }
  return { botIds, reused, created }
}
