// Applies a validated squad proposal: makes the bots it lacks with their SOUL.md and skills,
// then create the project-bound group through the existing bots group runtime. Retries are idempotent.
import type { Bot } from '../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { BotGroup } from '../../shared/bots/bot-group-schema'
import { isBotBoundElsewhere } from '../../shared/bots/bot-project-context'
import type { SquadBotOperationResult, SquadBotUpdate } from '../../shared/bots/squad-bot-action'
import type { SquadProposal, SquadProposalMember } from '../../shared/bots/squad-proposal'
import { SquadProposalSchema } from '../../shared/bots/squad-proposal'
import { squadGroupRoleOf } from '../../shared/bots/squad-group-roles'
import { formatZodError } from '../../shared/bots/squad-reply-block'
import type { SquadProposalApplyResult } from '../../shared/bots/squad-manager'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { runtimeBotGroups } from '../bots/bot-group-runtime'
import { isBotAgentEnabled, squadAgentDisabledMessage } from '../bots/bot-group-agent-enabled'
import { createSquadBot } from './squad-bot-create'
import { defaultSquadProposalStore, type SquadProposalStore } from './squad-proposal-store'
import { publicSquadErrorText as errorText } from './squad-public-error'
import { squadSourceUrl } from '../../shared/bots/squad-source-link'
import { squadProposalFingerprint } from './squad-proposal-fingerprint'

type ChangeBots = (operations: readonly SquadBotUpdate[]) => Promise<SquadBotOperationResult[]>

export type SquadProposalApplyOptions = {
  /** Moves members to the engine or model their card shows. */
  changeBots?: ChangeBots
  proposalStore?: SquadProposalStore
}

const applyQueues = new WeakMap<OrcaRuntimeService, Promise<void>>()

function serializeApply<T>(runtime: OrcaRuntimeService, work: () => Promise<T>): Promise<T> {
  const previous = applyQueues.get(runtime) ?? Promise.resolve()
  const run = previous.then(work, work)
  applyQueues.set(
    runtime,
    run.then(
      () => undefined,
      () => undefined
    )
  )
  return run
}

function sameBotIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index])
}

/** Why a bot can't join a group on this project; null when it can. */
function joinRefusal(
  bot: Bot | undefined,
  projectId: string,
  projectIds: ReadonlySet<string>
): string | null {
  if (!bot || bot.hostId !== LOCAL_EXECUTION_HOST_ID || bot.systemRole) {
    return '已经不存在，请重新选择'
  }
  if (bot.paused) {
    return '已暂停，请先恢复它或换一个'
  }
  return isBotBoundElsewhere(bot, projectId, projectIds) ? '绑定在别的项目上，不能加入这个群' : null
}

function validateMembers(
  runtime: OrcaRuntimeService,
  members: readonly SquadProposalMember[],
  projectId: string,
  projectIds: ReadonlySet<string>,
  botById: ReadonlyMap<string, Bot>
): void {
  for (const member of members) {
    if (member.kind === 'new') {
      if (!isBotAgentEnabled(runtime, member.bot.agent)) {
        throw new Error(`“${member.bot.name}”${squadAgentDisabledMessage(member.bot.agent)}`)
      }
      continue
    }
    const bot = botById.get(member.botId)
    const refusal = joinRefusal(bot, projectId, projectIds)
    if (refusal) {
      throw new Error(`“${bot?.name ?? member.botId}”${refusal}`)
    }
    const targetAgent = member.agent ?? bot!.agent
    if (!isBotAgentEnabled(runtime, targetAgent)) {
      throw new Error(`“${bot!.name}”${squadAgentDisabledMessage(targetAgent)}`)
    }
  }
}

/** Before the group is made, so its first turn already runs on what the card said. */
async function changeMembers(
  members: readonly SquadProposalMember[],
  changeBots: ChangeBots | undefined
): Promise<void> {
  const operations = members.flatMap((member) =>
    member.kind === 'existing' && (member.agent !== undefined || member.model !== undefined)
      ? [
          {
            action: 'update' as const,
            botId: member.botId,
            ...(member.agent === undefined ? {} : { agent: member.agent }),
            ...(member.model === undefined ? {} : { model: member.model })
          }
        ]
      : []
  )
  if (operations.length === 0) {
    return
  }
  if (!changeBots) {
    throw new Error('这里不能更换成员的引擎或模型')
  }
  for (const result of await changeBots(operations)) {
    if (!result.ok) {
      throw new Error(`更换成员的引擎或模型失败：${result.error}`)
    }
  }
}

async function findOrCreateGroup(
  runtime: OrcaRuntimeService,
  proposal: SquadProposal,
  botIds: readonly string[],
  initialReplyBotId: string | undefined
): Promise<BotGroup> {
  const groups = runtimeBotGroups(runtime)
  const sourceUrl = proposal.sourceUrl && squadSourceUrl(proposal.sourceUrl)
  const existing = groups.store.list().find(
    (entry) =>
      entry.name === proposal.groupName &&
      (entry.projectId ?? null) === proposal.projectId &&
      sameBotIds(
        entry.members.map((member) => member.botId),
        botIds
      )
  )
  if (existing) {
    return existing
  }
  try {
    return await groups.create({
      name: proposal.groupName,
      botIds: [...botIds],
      ...(initialReplyBotId ? { initialReplyBotId } : {}),
      projectId: proposal.projectId,
      ...(sourceUrl ? { sourceUrl } : {})
    })
  } catch (error) {
    throw new Error(`创建群组失败：${errorText(error)}。已经建好的 Bot 会保留，可以直接重试`, {
      cause: error
    })
  }
}

export async function applySquadProposal(
  runtime: OrcaRuntimeService,
  input: unknown,
  options: SquadProposalApplyOptions = {}
): Promise<SquadProposalApplyResult> {
  const parsed = SquadProposalSchema.safeParse(input)
  if (!parsed.success) {
    throw new Error(`建群方案无效：${formatZodError(parsed.error)}`)
  }
  const proposal = parsed.data
  return serializeApply(runtime, () => applyInner(runtime, proposal, options))
}

async function applyInner(
  runtime: OrcaRuntimeService,
  proposal: SquadProposal,
  options: SquadProposalApplyOptions
): Promise<SquadProposalApplyResult> {
  runtime.bots.assertEnabled()
  const store = options.proposalStore ?? defaultSquadProposalStore()
  const projectIds = new Set(runtime.listProjects().map((entry) => entry.id))
  if (!projectIds.has(proposal.projectId)) {
    throw new Error('方案绑定的项目不存在，请重新选择')
  }
  const fingerprint = squadProposalFingerprint(proposal)

  let record = await store.load(proposal.proposalId)
  const finishedId = record?.groupId
  const finished = runtimeBotGroups(runtime)
    .store.list()
    .find((group) => group.id === finishedId)
  if (finished && record?.fingerprint !== fingerprint) {
    throw new Error('这份方案已经按别的内容执行过，请重新生成一份')
  }
  if (finished) {
    return { group: finished, created: 0, reused: finished.members.length }
  }
  const botById = new Map(runtime.bots.list().map((bot) => [bot.id, bot]))
  const { members } = proposal
  record = {
    version: 1,
    ownerScope: store.ownerScope,
    fingerprint,
    proposalId: proposal.proposalId,
    groupName: proposal.groupName,
    projectId: proposal.projectId,
    // Bots an earlier attempt made, still wanted after any edit to the card since.
    members: (record?.members ?? []).filter(({ key, botId }) =>
      members.some(
        (member) =>
          member.key === key &&
          member.kind === 'new' &&
          member.bot.name === botById.get(botId)?.name
      )
    ),
    updatedAt: Date.now()
  }
  validateMembers(runtime, members, proposal.projectId, projectIds, botById)

  const botIdByKey = new Map<string, string>()
  let created = 0
  for (const member of members) {
    if (member.kind === 'existing') {
      botIdByKey.set(member.key, member.botId)
      continue
    }
    let botId = record.members.find((entry) => entry.key === member.key)?.botId
    if (!botId) {
      try {
        botId = (await createSquadBot(runtime, member.bot)).id
      } catch (error) {
        throw new Error(`创建“${member.bot.name}”失败：${errorText(error)}`, { cause: error })
      }
      created += 1
      record = {
        ...record,
        members: [...record.members, { key: member.key, botId }],
        updatedAt: Date.now()
      }
      await store.save(record)
    }
    botIdByKey.set(member.key, botId)
  }
  await changeMembers(members, options.changeBots)
  const botIds = [...botIdByKey.values()]
  const bots = runtime.bots.list().filter((bot) => botIds.includes(bot.id))
  if (bots.some((bot) => bot.projectId)) {
    runtime.notifyMcpServersChanged?.()
  }
  const lead =
    botIdByKey.get(proposal.leadKey ?? '') ??
    bots.find((bot) => squadGroupRoleOf(bot) === 'lead')?.id
  const group = await findOrCreateGroup(runtime, proposal, botIds, lead)
  await store.save({ ...record, groupId: group.id, updatedAt: Date.now() })
  return { group, created, reused: botIds.length - created }
}
