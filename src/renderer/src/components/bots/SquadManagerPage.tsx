import React, { useEffect, useMemo, useRef } from 'react'
import { ArrowLeft, RefreshCw, TriangleAlert, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useBots } from '@/lib/bot-catalog'
import { useAppStore } from '@/store'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { useBotHostProjects } from './BotProjectPicker'
import { useBotAgentMenu } from './use-bot-agent-choices'
import { SquadManagerChatTimeline } from './SquadManagerChatTimeline'
import { SquadManagerComposer } from './SquadManagerComposer'
import { SquadManagerProposalCard } from './SquadManagerProposalCard'
import { SquadManagerRoleActionCard } from './SquadManagerRoleActionCard'
import { SquadRoleLibraryPanel } from './SquadRoleLibraryPanel'
import { useSquadManagerChat } from './use-squad-manager-chat'
import { useSquadManagerProposal } from './use-squad-manager-proposal'
import { useSquadManagerRoleAction } from './use-squad-manager-role-action'
import { useSquadRoles } from './use-squad-roles'

export default function SquadManagerPage(): React.JSX.Element {
  const existingBots = useBots()
  const hostProjects = useBotHostProjects(LOCAL_EXECUTION_HOST_ID)
  const defaultProjectId = hostProjects[0]?.id ?? ''
  const worktreesByRepo = useAppStore(selectWorktreesByRepo)
  const closeSquadManagerPage = useAppStore((s) => s.closeSquadManagerPage)
  const rolesState = useSquadRoles()

  const projectIds = useMemo(
    () => new Set(hostProjects.map((project) => project.id)),
    [hostProjects]
  )
  const projectBranches = useMemo(() => {
    const map = new Map<string, string>()
    for (const worktrees of Object.values(worktreesByRepo)) {
      for (const wt of worktrees) {
        if (wt.projectId && wt.branch && (wt.isMainWorktree || !map.has(wt.projectId))) {
          map.set(wt.projectId, wt.branch.replace(/^refs\/heads\//, ''))
        }
      }
    }
    return map
  }, [worktreesByRepo])

  const proposalState = useSquadManagerProposal({
    existingBots,
    projectIds,
    defaultProjectId,
    roles: rolesState.roles,
    saveRole: rolesState.saveRole
  })

  const roleActionState = useSquadManagerRoleAction({
    roles: rolesState.roles,
    saveRole: rolesState.saveRole,
    removeRole: rolesState.removeRole
  })

  const chat = useSquadManagerChat({
    defaultProjectId,
    existingBots,
    onIncomingCards: (cards) => {
      if (cards.proposal) {
        proposalState.applyIncomingProposal(cards.proposal)
      }
      if (cards.roleAction) {
        roleActionState.applyIncomingRoleAction(cards.roleAction)
      }
    },
    onResetCards: () => {
      proposalState.resetProposal()
      roleActionState.resetRoleAction()
    }
  })

  const timelineRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = timelineRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  }, [
    chat.messages,
    chat.streamingText,
    chat.sending,
    chat.sendError,
    proposalState.proposal?.proposalId,
    roleActionState.roleAction?.actionId
  ])

  const agentMenu = useBotAgentMenu(
    LOCAL_EXECUTION_HOST_ID,
    chat.fallbackReason === null,
    chat.engine ?? undefined
  )
  const managerWorktreeId = chat.status?.folderWorkspaceId
    ? folderWorkspaceKey(chat.status.folderWorkspaceId)
    : undefined
  const availableAgents = chat.status?.agents ?? []
  const baseAgents = availableAgents.length > 0 ? availableAgents : agentMenu.choices
  const agentOptions =
    chat.engine && !baseAgents.includes(chat.engine) ? [...baseAgents, chat.engine] : baseAgents
  const selectedProjectBranch =
    (proposalState.proposal?.projectId
      ? projectBranches.get(proposalState.proposal.projectId)
      : undefined) ?? (proposalState.proposal?.projectId ? '当前主分支' : '请选择绑定项目')
  const anyApplying = proposalState.applying || roleActionState.applying
  const composerDisabled = anyApplying || chat.booting || Boolean(chat.initError)
  const { proposal, validation } = proposalState

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <Users className="size-4" />
            </span>
            <div className="min-w-0">
              <h1 className="text-[15px] font-semibold text-foreground">管理员</h1>
              <p className="truncate text-[11px] text-muted-foreground">
                AI 多轮对话维护全局角色模板或生成可编辑建队方案，确认后保存或拉群绑定项目分支
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={
                chat.booting ||
                anyApplying ||
                Boolean(chat.initError) ||
                (!chat.fallbackReason && chat.sending)
              }
              onClick={() => void chat.startNewSession()}
            >
              <RefreshCw />
              新会话
            </Button>
            <Button type="button" variant="outline" size="xs" onClick={closeSquadManagerPage}>
              <ArrowLeft />
              返回
            </Button>
          </div>
        </div>

        {chat.fallbackReason ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-status-warning/40 bg-status-warning/10 px-5 py-2 text-[11px] text-status-warning-foreground">
            <div className="flex min-w-0 items-start gap-1.5">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span className="break-words">{chat.fallbackReason}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={chat.booting || chat.sending || anyApplying}
              onClick={() => void chat.loadSession()}
            >
              重新检测 AI 引擎
            </Button>
          </div>
        ) : null}

        <SquadManagerChatTimeline
          timelineRef={timelineRef}
          booting={chat.booting}
          initError={chat.initError}
          messages={chat.messages}
          sending={chat.sending}
          streamingText={chat.streamingText}
          sendError={chat.sendError}
          fallbackMode={chat.fallbackReason !== null}
          applying={anyApplying}
          onRetryConnect={() => void chat.loadSession()}
          onRetrySend={() => {
            if (!anyApplying) {
              chat.retryLastSend()
            }
          }}
        >
          {roleActionState.roleAction &&
          roleActionState.validation &&
          !chat.booting &&
          !chat.initError ? (
            <SquadManagerRoleActionCard
              roleAction={roleActionState.roleAction}
              validation={roleActionState.validation}
              roles={rolesState.roles}
              applying={roleActionState.applying}
              applyError={roleActionState.applyError}
              sending={chat.sending}
              onUpdateRole={roleActionState.updateUpsertRole}
              onRemoveOperation={roleActionState.removeOperation}
              onApply={() => {
                if (!chat.sending) {
                  void roleActionState.handleConfirm()
                }
              }}
              onCancel={roleActionState.cancelRoleAction}
            />
          ) : null}
          {proposal && validation && !chat.booting && !chat.initError ? (
            <SquadManagerProposalCard
              proposal={proposal}
              validation={validation}
              existingBots={existingBots}
              roles={rolesState.roles}
              projectBranch={selectedProjectBranch}
              applying={proposalState.applying}
              progress={proposalState.applyProgress}
              applyError={proposalState.applyError}
              notice={proposalState.proposalNotice}
              fallbackMode={chat.fallbackReason !== null}
              sending={chat.sending}
              savingTemplateKeys={proposalState.savingTemplateKeys}
              onChange={proposalState.handleChange}
              onApply={() => {
                if (!chat.sending) {
                  void proposalState.handleConfirm()
                }
              }}
              onCancel={proposalState.cancelProposal}
              onSaveTemplate={(member) => void proposalState.handleSaveTemplate(member.key)}
            />
          ) : null}
        </SquadManagerChatTimeline>

        <SquadManagerComposer
          disabled={composerDisabled}
          sending={chat.sending}
          fallbackMode={chat.fallbackReason !== null}
          engine={chat.engine}
          launch={chat.launch}
          worktreeId={managerWorktreeId}
          agentMenuModel={agentMenu.model}
          agentOptions={agentOptions}
          onSend={(text) => {
            if (anyApplying) {
              return false
            }
            return chat.sendText(text)
          }}
          onCancel={chat.cancelSending}
          onChangeAgentSetup={chat.setAgentSetup}
        />
      </div>

      <SquadRoleLibraryPanel
        roles={rolesState.roles}
        loading={rolesState.loading}
        error={rolesState.error}
        onRetry={() => void rolesState.refresh()}
        onSaveRole={async (role) => {
          await rolesState.saveRole(role)
        }}
        onDeleteRole={async (id) => {
          await rolesState.removeRole(id)
        }}
        onUseRole={proposalState.handleUseRole}
      />
    </div>
  )
}
