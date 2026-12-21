// Applies a validated squad proposal: reuse/create selected bots with their SOUL.md and skills,
// then create the project-bound group through the existing bots group runtime. Retries are idempotent.
import type { Bot } from '../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { BotGroup } from '../../shared/bots/bot-group-schema'
import type { SquadProposal, SquadProposalMember } from '../../shared/bots/squad-proposal'
import { SquadProposalSchema, formatZodError } from '../../shared/bots/squad-proposal'
import { isBuiltinSquadRoleId, type SquadRoleProfile } from '../../shared/bots/squad-role-profile'
import type { SquadProposalApplyResult } from '../../shared/bots/squad-manager'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { runtimeBotGroups } from '../bots/bot-group-runtime'
import { botShareCreateDeps } from '../runtime/rpc/methods/bots-share-create-deps'
import { defaultSquadRoleLibrary, type SquadRoleLibrary } from './squad-role-library'
import {
  defaultSquadProposalStore,
  type SquadProposalApplyRecord,
  type SquadProposalStore
} from './squad-proposal-store'
import { createSquadMemberBot } from './squad-role-bot-create'
import { publicSquadErrorText as errorText } from './squad-public-error'
import { squadProposalFingerprint } from './squad-proposal-fingerprint'

export { squadRoleSkillMarkdown, squadRoleSkillSeeds } from './squad-role-bot-create'

export type SquadProposalApplyOptions = {
  roleLibrary?: SquadRoleLibrary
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

/** Reuse is server-resolved: only an ordinary local bot matching the member's built-in template or name/handle. */
function isEligibleReuseBot(bot: Bot, member: SquadProposalMember): boolean {
  if (bot.hostId !== LOCAL_EXECUTION_HOST_ID || bot.systemRole) {
    return false
  }
  if (isBuiltinSquadRoleId(member.roleId) && bot.templateId === member.roleId) {
    return true
  }
  const names = new Set(
    [member.name, member.handle]
      .map((name) => name.trim().toLowerCase())
      .filter((name) => name.length > 0)
  )
  return names.has(bot.name.trim().toLowerCase())
}

function sameBotIds(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((id, index) => id === right[index])
}

async function upsertRecordMember(
  store: SquadProposalStore,
  record: SquadProposalApplyRecord,
  key: string,
  botId: string
): Promise<SquadProposalApplyRecord> {
  const members = record.members.some((entry) => entry.key === key)
    ? record.members.map((entry) => (entry.key === key ? { key, botId } : entry))
    : [...record.members, { key, botId }]
  const next: SquadProposalApplyRecord = { ...record, members, updatedAt: Date.now() }
  await store.save(next)
  return next
}

function applyResult(
  group: BotGroup,
  created: number,
  reused: number,
  botIds: readonly string[]
): SquadProposalApplyResult {
  return { group, created, reused, botIds: [...botIds] }
}

function validateProposalTargets(
  runtime: OrcaRuntimeService,
  proposal: SquadProposal,
  roles: readonly SquadRoleProfile[]
): Map<string, SquadRoleProfile> {
  const selected = proposal.members.filter((member) => member.selected)
  if (selected.length < 2) {
    throw new Error('建队方案至少需要选择 2 名成员')
  }
  if (!runtime.listProjects().some((entry) => entry.id === proposal.projectId)) {
    throw new Error(`方案绑定的项目不存在：${proposal.projectId}`)
  }
  const roleById = new Map<string, SquadRoleProfile>(
    roles.map((role): [string, SquadRoleProfile] => [role.id, role])
  )
  for (const member of selected) {
    if (member.customRole) {
      if (member.customRole.id !== member.roleId) {
        throw new Error(`成员“${member.name}”的 customRole.id 与 roleId 不一致`)
      }
      if (isBuiltinSquadRoleId(member.customRole.id)) {
        throw new Error(`行内自定义角色不能使用内置角色 id：${member.customRole.id}`)
      }
      continue
    }
    if (!roleById.has(member.roleId)) {
      throw new Error(`成员“${member.name}”引用的角色不存在：${member.roleId}`)
    }
  }
  return roleById
}

function validateStaffing(
  proposal: SquadProposal,
  record: SquadProposalApplyRecord,
  botById: ReadonlyMap<string, Bot>
): Map<string, string> {
  const reuseByKey = new Map<string, string>()
  const plannedReuseIds = new Set<string>()
  for (const member of proposal.members.filter((entry) => entry.selected)) {
    const recorded = record.members.find((entry) => entry.key === member.key)
    if (recorded && botById.has(recorded.botId)) {
      continue
    }
    if (member.staffing.mode !== 'reuse') {
      continue
    }
    const target = botById.get(member.staffing.botId)
    if (!target) {
      throw new Error(
        `成员“${member.name}”要复用的机器人不存在：${member.staffing.botId}（请从现有花名册重新选择）`
      )
    }
    if (!isEligibleReuseBot(target, member)) {
      throw new Error(
        `成员“${member.name}”要复用的机器人与角色/名称不匹配：${target.name}（只能复用同名或同内置模板的本地机器人）`
      )
    }
    if (plannedReuseIds.has(target.id)) {
      throw new Error(`多个成员不能复用同一个机器人：${target.name}`)
    }
    plannedReuseIds.add(target.id)
    reuseByKey.set(member.key, target.id)
  }
  return reuseByKey
}

async function ensureCustomRolesSaved(
  library: SquadRoleLibrary,
  proposal: SquadProposal
): Promise<void> {
  for (const member of proposal.members.filter((entry) => entry.selected)) {
    if (!member.customRole || !member.saveRoleToLibrary) {
      continue
    }
    try {
      await library.saveForApply(member.customRole)
    } catch (error) {
      throw new Error(`保存自定义角色“${member.customRole.name}”失败：${errorText(error)}`)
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
      projectId: proposal.projectId
    })
  } catch (error) {
    throw new Error(
      `创建项目群失败：${errorText(error)}。已创建的机器人和执行进度已记录，可直接重试同一方案。`,
      { cause: error }
    )
  }
}

export async function applySquadProposal(
  runtime: OrcaRuntimeService,
  input: unknown,
  options: SquadProposalApplyOptions = {}
): Promise<SquadProposalApplyResult> {
  const parsed = SquadProposalSchema.safeParse(input)
  if (!parsed.success) {
    throw new Error(`建队方案无效：${formatZodError(parsed.error)}`)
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
  const library = options.roleLibrary ?? defaultSquadRoleLibrary()
  const roles = await library.list().catch(() => [] as SquadRoleProfile[])
  const roleById = validateProposalTargets(runtime, proposal, roles)
  const fingerprint = squadProposalFingerprint(proposal)

  let record = await store.load(proposal.proposalId)
  if (record && record.fingerprint !== fingerprint) {
    throw new Error(
      `方案冲突：proposalId“${proposal.proposalId}”已被另一份不同方案使用，请生成新的 proposalId 后重试。`
    )
  }
  const groups = runtimeBotGroups(runtime)
  if (record?.groupId) {
    const existingGroup = groups.store.list().find((group) => group.id === record?.groupId)
    if (existingGroup) {
      const recordedBotIds = record.members.map((entry) => entry.botId)
      const groupMatches =
        existingGroup.name === record.groupName &&
        (existingGroup.projectId ?? null) === record.projectId &&
        sameBotIds(
          existingGroup.members.map((member) => member.botId),
          recordedBotIds
        )
      if (!groupMatches) {
        throw new Error('方案执行记录与现有群组不一致，请使用新的 proposalId 重新生成方案。')
      }
      return applyResult(existingGroup, 0, recordedBotIds.length, recordedBotIds)
    }
  }
  record = {
    version: 1,
    ownerScope: store.ownerScope,
    fingerprint,
    proposalId: proposal.proposalId,
    groupName: proposal.groupName,
    projectId: proposal.projectId,
    members: record?.members ?? [],
    updatedAt: Date.now()
  }
  const botById = new Map(runtime.bots.list().map((bot) => [bot.id, bot]))
  const reuseByKey = validateStaffing(proposal, record, botById)
  await ensureCustomRolesSaved(library, proposal)

  const deps = botShareCreateDeps(runtime)
  const selected = proposal.members.filter((member) => member.selected)
  const botIds: string[] = []
  let created = 0
  let reused = 0
  for (const member of selected) {
    const recorded = record.members.find((entry) => entry.key === member.key)
    const existingRecorded = recorded ? botById.get(recorded.botId) : undefined
    if (existingRecorded) {
      botIds.push(existingRecorded.id)
      reused += 1
      continue
    }
    if (member.staffing.mode === 'reuse') {
      const targetId = reuseByKey.get(member.key) ?? member.staffing.botId
      const target = botById.get(targetId)
      if (!target) {
        throw new Error(`成员“${member.name}”要复用的机器人不存在：${targetId}`)
      }
      botIds.push(target.id)
      reused += 1
      record = await upsertRecordMember(store, record, member.key, target.id)
      continue
    }
    const role = member.customRole ?? roleById.get(member.roleId)
    if (!role) {
      throw new Error(`成员“${member.name}”引用的角色不存在：${member.roleId}`)
    }
    let bot: Bot
    try {
      bot = await createSquadMemberBot(runtime, deps, proposal, member, role)
    } catch (error) {
      throw new Error(`创建成员“${member.name}”失败：${errorText(error)}`, { cause: error })
    }
    botIds.push(bot.id)
    created += 1
    botById.set(bot.id, bot)
    record = await upsertRecordMember(store, record, member.key, bot.id)
    await runtime.bots.endFirstRun(bot.id).catch((error: unknown) => {
      console.warn('[squad-manager] ending first run for created bot failed:', error)
    })
  }
  if (botIds.some((id) => botById.get(id)?.projectId)) {
    runtime.notifyMcpServersChanged?.()
  }
  const managerIndex = selected.findIndex((member) => member.roleId === 'squad-project-manager')
  const initialReplyBotId = managerIndex === -1 ? undefined : botIds[managerIndex]
  const group = await findOrCreateGroup(runtime, proposal, botIds, initialReplyBotId)
  await store.save({ ...record, groupId: group.id, updatedAt: Date.now() })
  return applyResult(group, created, reused, botIds)
}
