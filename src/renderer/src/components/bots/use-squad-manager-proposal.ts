import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import type { Bot } from '../../../../shared/bot-types'
import type { SquadProposal } from '../../../../shared/bots/squad-proposal'
import { openBotGroup } from '@/lib/bot-group-catalog'
import { refreshBotGroups } from '@/lib/bot-group-list'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { appendToNativeChatComposerDraft } from '../native-chat/drafts/native-chat-composer-draft-store'
import {
  joinableBots,
  proposalErrors,
  withDistinctFaces,
  withKnownProject
} from './squad-manager-cards'
import { applySquadProposal } from './squad-manager-contract'
import { squadManagerErrorMessage } from './squad-manager-errors'
import type { SettleSquadCard } from './squad-manager-messages'

/** The group card the owner is looking at: edited here, made on the host. */
export function useSquadManagerProposal(
  bots: readonly Bot[],
  projectIds: ReadonlySet<string>,
  onSettled: SettleSquadCard
) {
  const t = useTranslate()
  const disabledTuiAgents = useAppStore((state) => state.settings?.disabledTuiAgents)
  const [proposal, setProposal] = useState<SquadProposal | null>(null)
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState<string | null>(null)
  const errors = useMemo(
    () =>
      proposal
        ? proposalErrors(proposal, bots, projectIds, disabledTuiAgents)
        : new Map<string, string>(),
    [bots, disabledTuiAgents, projectIds, proposal]
  )

  const joinable = useMemo(
    () => (proposal ? joinableBots(bots, proposal.projectId, projectIds) : []),
    [bots, projectIds, proposal]
  )

  const show = (next: SquadProposal | null): void => {
    setProposal(next && withDistinctFaces(withKnownProject(next, projectIds), bots))
    setApplyError(null)
  }
  const confirm = async (): Promise<void> => {
    if (!proposal || applying || errors.size > 0) {
      return
    }
    setApplying(true)
    setApplyError(null)
    try {
      const { group, created, reused } = await applySquadProposal(proposal)
      onSettled(proposal.proposalId, 'applied')
      setProposal(null)
      toast.success(
        t(
          'bots.manager.groupCreated',
          'Created project group “{{name}}”: {{created}} new members, {{reused}} reused',
          { name: group.name, created, reused }
        )
      )
      const { request = '', sourceUrl } = proposal
      const text = [request, request.includes(sourceUrl ?? '') ? '' : sourceUrl]
        .filter(Boolean)
        .join('\n')
      if (text) {
        appendToNativeChatComposerDraft(`bot-group:${group.id}`, { text })
      }
      // The group exists even if the sidebar's list could not be read again.
      await refreshBotGroups().catch(() => undefined)
      await openBotGroup(group)
    } catch (error) {
      setApplyError(squadManagerErrorMessage(error))
    }
    setApplying(false)
  }
  const cancel = (): void => {
    if (proposal && !applying) {
      onSettled(proposal.proposalId, 'dismissed')
      show(null)
    }
  }
  return {
    proposal,
    errors,
    joinable,
    applying,
    applyError,
    show,
    change: (update: (current: SquadProposal) => SquadProposal): void => {
      setProposal((current) => current && update(current))
      setApplyError(null)
    },
    confirm,
    cancel
  }
}
