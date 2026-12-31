// Checks and edits on the manager's cards before the owner confirms them.
import type { Bot, BotAgent } from '../../../../shared/bot-types'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { isTuiAgentEnabled } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import {
  squadModelIssueText,
  type SquadModelIssue
} from '../../../../shared/bots/squad-model-names'
import { botAgentLabel } from './bot-presentation'
import type { SquadBotAction, SquadBotOperation } from '../../../../shared/bots/squad-bot-action'
import { SquadBotOperationsSchema } from '../../../../shared/bots/squad-bot-action'
import { SquadBotDefinitionSchema } from '../../../../shared/bots/squad-bot-definition'
import { isBotBoundElsewhere } from '../../../../shared/bots/bot-project-context'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import {
  SQUAD_PROPOSAL_MAX_MEMBERS,
  SQUAD_PROPOSAL_MIN_MEMBERS,
  type SquadProposal,
  type SquadProposalMember
} from '../../../../shared/bots/squad-proposal'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { parseBotAvatar, PICKABLE_BOT_MASCOT_IDS } from '../../../../shared/bot-avatar'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'

/** By member key or operation index; `''` holds what is wrong with the card itself. */
export type SquadCardErrors = ReadonlyMap<string, string>

const FIELD_LABELS: Record<string, string> = {
  name: '名称',
  handle: '@名称',
  purpose: '定位',
  does: '职责',
  watches: '关注',
  reports: '汇报',
  skills: '技能',
  model: '模型',
  soul: '职责说明'
}

function firstIssue(error: {
  issues: readonly { path: readonly PropertyKey[]; message: string }[]
}): string {
  const issue = error.issues[0]
  const field = FIELD_LABELS[String(issue.path.findLast((part) => typeof part === 'string'))]
  return field ? `${field}：${issue.message}` : issue.message
}

function localBots(bots: readonly Bot[]): Bot[] {
  return bots.filter((bot) => bot.hostId === LOCAL_EXECUTION_HOST_ID)
}

function nameTaken(name: string, bots: readonly Bot[], exceptId?: string): boolean {
  const key = name.trim().toLowerCase()
  return localBots(bots).some((bot) => bot.id !== exceptId && bot.name.toLowerCase() === key)
}

/** Bots that can join a group on this project: a bot bound to another one carries its secrets. */
export function joinableBots(
  bots: readonly Bot[],
  projectId: string,
  projectIds: ReadonlySet<string>
): Bot[] {
  return localBots(bots).filter(
    (bot) => !bot.paused && !isBotBoundElsewhere(bot, projectId, projectIds)
  )
}

function disabledAgentError(
  agent: BotAgent,
  disabledAgents: readonly TuiAgent[] | undefined
): string | null {
  return isTuiAgentEnabled(agent, disabledAgents)
    ? null
    : `${botAgentLabel(agent)} 已停用，请先在设置中启用或改选其他引擎`
}

function memberError(
  member: SquadProposalMember,
  bots: readonly Bot[],
  projectId: string,
  projectIds: ReadonlySet<string>,
  disabledAgents: readonly TuiAgent[] | undefined
): string | null {
  if (member.kind === 'new') {
    const parsed = SquadBotDefinitionSchema.safeParse(member.bot)
    return !parsed.success
      ? firstIssue(parsed.error)
      : nameTaken(member.bot.name, bots)
        ? '已有同名的 Bot，请换个名称，或改用已有的'
        : (disabledAgentError(member.bot.agent, disabledAgents) ??
          modelError(member.modelIssue, member.bot.model))
  }
  const bot = localBots(bots).find((entry) => entry.id === member.botId)
  return !bot
    ? `没有找到这个 Bot（${member.botId}）`
    : bot.paused
      ? '这个 Bot 已暂停'
      : joinableBots([bot], projectId, projectIds).length === 0
        ? '它绑定在别的项目上，不能加入'
        : (disabledAgentError(member.agent ?? bot.agent, disabledAgents) ??
          modelError(member.modelIssue, member.model))
}

export function proposalErrors(
  proposal: SquadProposal,
  bots: readonly Bot[],
  projectIds: ReadonlySet<string>,
  disabledAgents?: readonly TuiAgent[]
): SquadCardErrors {
  const errors = new Map<string, string>()
  const names = new Set<string>()
  for (const member of proposal.members) {
    const name = member.kind === 'new' ? member.bot.name.trim().toLowerCase() : null
    const error =
      memberError(member, bots, proposal.projectId, projectIds, disabledAgents) ??
      (name && names.has(name) ? '这份方案里有两个同名的 Bot' : null)
    if (name) {
      names.add(name)
    }
    if (error) {
      errors.set(member.key, error)
    }
  }
  const card = !proposal.groupName.trim()
    ? '请填写群组名称'
    : !projectIds.has(proposal.projectId)
      ? '请选择项目'
      : proposal.members.length < SQUAD_PROPOSAL_MIN_MEMBERS
        ? `一个群至少要 ${SQUAD_PROPOSAL_MIN_MEMBERS} 个 Bot`
        : null
  if (card) {
    errors.set('', card)
  }
  return errors
}

/** The model may name a project that isn't there; the owner then picks one. */
export function withKnownProject(
  proposal: SquadProposal,
  projectIds: ReadonlySet<string>
): SquadProposal {
  return projectIds.has(proposal.projectId)
    ? proposal
    : { ...proposal, projectId: projectIds.size === 1 ? [...projectIds][0] : '' }
}

/** New bots the manager gave no picture each get one of their own, not the same first letter. */
export function withDistinctFaces(proposal: SquadProposal, bots: readonly Bot[]): SquadProposal {
  const used = new Set(
    proposal.members.flatMap((member) => {
      const avatar =
        member.kind === 'existing'
          ? parseBotAvatar(bots.find((bot) => bot.id === member.botId)?.avatar ?? null)
          : null
      return avatar?.kind === 'mascot'
        ? [avatar.id]
        : member.kind === 'new' && member.bot.mascot
          ? [member.bot.mascot]
          : []
    })
  )
  return {
    ...proposal,
    members: proposal.members.map((member) => {
      if (member.kind !== 'new' || member.bot.mascot) {
        return member
      }
      const mascot = PICKABLE_BOT_MASCOT_IDS.find((id) => !used.has(id))
      if (!mascot) {
        return member
      }
      used.add(mascot)
      return { ...member, bot: { ...member.bot, mascot } }
    })
  }
}

export function addExistingMember(proposal: SquadProposal, botId: string): SquadProposal {
  return proposal.members.length >= SQUAD_PROPOSAL_MAX_MEMBERS
    ? proposal
    : {
        ...proposal,
        members: [
          ...proposal.members,
          { kind: 'existing', key: `m-${createNonSecureContextUuid().slice(0, 8)}`, botId }
        ]
      }
}

export function botActionErrors(
  action: SquadBotAction,
  bots: readonly Bot[],
  disabledAgents?: readonly TuiAgent[]
): SquadCardErrors {
  const errors = new Map<string, string>()
  action.operations.forEach((operation, index) => {
    const error = operationError(operation, bots, disabledAgents)
    if (error) {
      errors.set(String(index), error)
    }
  })
  const whole = SquadBotOperationsSchema.safeParse(action.operations)
  if (errors.size === 0 && !whole.success) {
    errors.set('', firstIssue(whole.error))
  }
  return errors
}

function operationError(
  operation: SquadBotOperation,
  bots: readonly Bot[],
  disabledAgents: readonly TuiAgent[] | undefined
): string | null {
  const parsed = SquadBotOperationsSchema.safeParse([operation])
  if (!parsed.success) {
    return firstIssue(parsed.error)
  }
  if (operation.action === 'create') {
    return nameTaken(operation.bot.name, bots)
      ? '已有同名的 Bot，请换个名称'
      : (disabledAgentError(operation.bot.agent, disabledAgents) ??
          modelError(operation.modelIssue, operation.bot.model))
  }
  if (!localBots(bots).some((bot) => bot.id === operation.botId)) {
    return `没有找到这个 Bot（${operation.botId}）`
  }
  return operation.action === 'update' &&
    operation.name !== undefined &&
    nameTaken(operation.name, bots, operation.botId)
    ? '已有同名的 Bot，请换个名称'
    : operation.action === 'update'
      ? ((operation.agent !== undefined
          ? disabledAgentError(operation.agent, disabledAgents)
          : null) ?? modelError(operation.modelIssue, operation.model))
      : null
}

/** Until the owner writes another model over the one that names none. */
function modelError(
  issue: SquadModelIssue | undefined,
  model: string | null | undefined
): string | null {
  return issue && issue.model === model ? squadModelIssueText(issue) : null
}

export function groupsOfBot(bot: Pick<Bot, 'id' | 'hostId'>, groups: readonly BotGroup[]) {
  return groups.filter(
    (group) =>
      group.hostId === bot.hostId &&
      [group, ...(group.threads ?? [])].some((room) =>
        room.members.some((member) => member.botId === bot.id)
      )
  )
}

const SKILL_SPLIT = /[\s,，、;；]+/u

export function parseSkillNames(text: string): string[] {
  return [...new Set(text.split(SKILL_SPLIT).filter(Boolean))]
}
