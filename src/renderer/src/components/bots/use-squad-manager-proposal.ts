import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { Bot } from '../../../../shared/bot-types'
import { openBotGroup } from '@/lib/bot-group-catalog'
import { refreshBotGroups } from '@/lib/bot-group-list'
import { useTranslate } from '@/i18n/use-translate'
import {
  applySquadProposal,
  SquadRoleProfileSchema,
  type SquadProposal,
  type SquadRoleProfile
} from './squad-manager-contract'
import { squadManagerErrorMessage } from './squad-manager-errors'
import {
  addMemberFromRole,
  memberToCustomRoleProfile,
  newSquadProposalId,
  normalizeIncomingProposal,
  prepareProposalForApply,
  SQUAD_MAX_MEMBERS,
  validateSquadProposal
} from './squad-manager-model'
import {
  isSquadProposalApplied,
  markSquadCardDismissed,
  markSquadProposalApplied
} from './squad-manager-messages'

function checkedRoleTemplate(
  member: SquadProposal['members'][number],
  roles: readonly SquadRoleProfile[]
): SquadRoleProfile {
  const existingIds = new Set(roles.map((role) => role.id))
  const checked = SquadRoleProfileSchema.safeParse(memberToCustomRoleProfile(member, existingIds))
  if (!checked.success) {
    const issue = checked.error.issues[0]
    const label = issue?.path.length ? issue.path.join('.') : 'role'
    throw new Error(`${label}: ${issue?.message ?? '角色模板格式无效'}`)
  }
  return checked.data
}

export function useSquadManagerProposal({
  existingBots,
  projectIds,
  defaultProjectId,
  roles,
  saveRole
}: {
  existingBots: readonly Bot[]
  projectIds: ReadonlySet<string>
  defaultProjectId: string
  roles: readonly SquadRoleProfile[]
  saveRole: (role: SquadRoleProfile) => Promise<SquadRoleProfile>
}) {
  const t = useTranslate()
  const [proposal, setProposal] = useState<SquadProposal | null>(null)
  const [proposalNotice, setProposalNotice] = useState<string | null>(null)
  const [applying, setApplying] = useState(false)
  const [applyProgress, setApplyProgress] = useState<string | null>(null)
  const [applyError, setApplyError] = useState<string | null>(null)
  const [savingTemplateKeys, setSavingTemplateKeys] = useState<ReadonlySet<string>>(new Set())

  const existingBotsRef = useRef(existingBots)
  const projectIdsRef = useRef(projectIds)
  const defaultProjectIdRef = useRef(defaultProjectId)
  const rolesRef = useRef(roles)
  const saveRoleRef = useRef(saveRole)
  const applyingRef = useRef(false)
  useEffect(() => {
    existingBotsRef.current = existingBots
    projectIdsRef.current = projectIds
    defaultProjectIdRef.current = defaultProjectId
    rolesRef.current = roles
    saveRoleRef.current = saveRole
  }, [defaultProjectId, existingBots, projectIds, roles, saveRole])

  const resetProposal = (): void => {
    setProposal(null)
    setProposalNotice(null)
    setApplyError(null)
    setApplyProgress(null)
    setSavingTemplateKeys(new Set())
  }

  const applyIncomingProposal = (incoming: SquadProposal): void => {
    const normalized = normalizeIncomingProposal(incoming, {
      projectIds: projectIdsRef.current,
      defaultProjectId: defaultProjectIdRef.current
    })
    const proposalId = isSquadProposalApplied(normalized.proposal.proposalId)
      ? newSquadProposalId()
      : normalized.proposal.proposalId
    setProposal({ ...normalized.proposal, proposalId })
    setProposalNotice(normalized.notice)
    setApplyError(null)
    setApplyProgress(null)
  }

  const handleChange = (updater: (prev: SquadProposal) => SquadProposal): void => {
    setProposal((prev) => (prev ? updater(prev) : prev))
    setApplyError(null)
  }

  const validation = useMemo(
    () => (proposal ? validateSquadProposal(proposal, { existingBots, projectIds }) : null),
    [existingBots, projectIds, proposal]
  )

  const handleConfirm = async (): Promise<void> => {
    if (!proposal || applyingRef.current) {
      return
    }
    const currentValidation = validateSquadProposal(proposal, {
      existingBots: existingBotsRef.current,
      projectIds: projectIdsRef.current
    })
    if (!currentValidation.valid) {
      toast.error(currentValidation.summary ?? '方案校验未通过，请检查后再提交')
      return
    }
    const cleaned = prepareProposalForApply(proposal)
    applyingRef.current = true
    setApplying(true)
    setApplyError(null)
    setApplyProgress('正在创建 Bot 并组建项目群，请稍候…')
    try {
      const result = await applySquadProposal(cleaned)
      try {
        await refreshBotGroups()
      } catch {
        // The group exists even if refreshing the sidebar list failed.
      }
      markSquadProposalApplied(proposal.proposalId)
      toast.success(
        t(
          'bots.manager.groupCreated',
          'Created project group “{{name}}”: {{created}} new members, {{reused}} reused',
          { name: result.group.name, created: result.created, reused: result.reused }
        )
      )
      applyingRef.current = false
      setApplying(false)
      setApplyProgress(null)
      setProposal(null)
      setProposalNotice(null)
      await openBotGroup(result.group)
    } catch (err) {
      const message = squadManagerErrorMessage(err)
      applyingRef.current = false
      setApplying(false)
      setApplyProgress(null)
      setApplyError(message)
      toast.error(message)
    }
  }

  const handleSaveTemplate = async (memberKey: string): Promise<void> => {
    const member = proposal?.members.find((entry) => entry.key === memberKey)
    if (!member || savingTemplateKeys.has(memberKey)) {
      return
    }
    setSavingTemplateKeys((prev) => new Set(prev).add(memberKey))
    try {
      const checked = checkedRoleTemplate(member, rolesRef.current)
      const saved = await saveRoleRef.current(checked)
      setProposal((prev) =>
        prev
          ? {
              ...prev,
              members: prev.members.map((entry) =>
                entry.key === memberKey
                  ? { ...entry, roleId: saved.id, customRole: saved, saveRoleToLibrary: false }
                  : entry
              )
            }
          : prev
      )
      toast.success(`已保存角色模板「${saved.name}」到全局角色库`)
    } catch (err) {
      toast.error(squadManagerErrorMessage(err))
    }
    setSavingTemplateKeys((prev) => {
      const next = new Set(prev)
      next.delete(memberKey)
      return next
    })
  }

  const handleUseRole = (role: SquadRoleProfile): void => {
    if (applyingRef.current) {
      return
    }
    if (proposal) {
      if (proposal.members.length >= SQUAD_MAX_MEMBERS) {
        toast.error(`成员数量已达上限（${SQUAD_MAX_MEMBERS} 名）`)
        return
      }
      setProposal((prev) => (prev ? addMemberFromRole(prev, role) : prev))
      return
    }
    const seed: SquadProposal = {
      version: 1,
      proposalId: newSquadProposalId(),
      groupName: '新特战队项目群',
      projectId: defaultProjectIdRef.current,
      members: []
    }
    setProposal(addMemberFromRole(seed, role))
    setProposalNotice(
      defaultProjectIdRef.current ? null : '当前未选择绑定项目，请选择或添加真实项目后再提交方案。'
    )
    setApplyError(null)
    setApplyProgress(null)
  }

  const cancelProposal = (): void => {
    if (applyingRef.current) {
      return
    }
    if (proposal) {
      markSquadCardDismissed(proposal.proposalId)
    }
    setProposal(null)
    setProposalNotice(null)
    setApplyError(null)
    setApplyProgress(null)
  }

  return {
    proposal,
    proposalNotice,
    validation,
    applying,
    applyProgress,
    applyError,
    savingTemplateKeys,
    applyIncomingProposal,
    resetProposal,
    handleChange,
    handleConfirm,
    handleSaveTemplate,
    handleUseRole,
    cancelProposal
  }
}
