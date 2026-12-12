import React, { useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowUp, Folder, GitBranch, Loader2, ShieldCheck, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { createBot, useBots } from '@/lib/bot-catalog'
import { openBotGroup } from '@/lib/bot-group-catalog'
import { refreshBotGroups } from '@/lib/bot-group-list'
import { callBotGroupRpc } from '@/lib/bot-group-rpc'
import { useAppStore } from '@/store'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import { isBotMascotId, mascotAvatar } from '../../../../shared/bot-avatar'
import { BOT_AGENTS, type BotAgent } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { BOT_GROUP_NAME_MAX_LENGTH } from '../../../../shared/bots/bot-group-pick'
import { proposalSeed } from '../../../../shared/bots/bot-proposal'
import { botTemplate, SQUAD_ROLE_PRESETS } from '../../../../shared/bots/bot-templates'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { botAgentLabel, botErrorText } from './bot-presentation'
import {
  buildSquadProposalFromPrompt,
  formatSquadManagerHm,
  makeUniqueSquadBotName,
  SQUAD_QUICK_EXAMPLES,
  type ManagerMessage,
  type SquadProposal
} from './squad-manager-model'
import { SquadRoleLibraryPanel } from './SquadRoleLibraryPanel'

export default function SquadManagerPage(): React.JSX.Element {
  const existingBots = useBots()
  const projects = useAppStore((s) => s.projects)
  const worktreesByRepo = useAppStore(selectWorktreesByRepo)
  const closeSquadManagerPage = useAppStore((s) => s.closeSquadManagerPage)

  const [messages, setMessages] = useState<ManagerMessage[]>(() => [
    {
      id: 'hr-welcome',
      sender: 'hr',
      time: formatSquadManagerHm(),
      text: '你好，我是管理员。告诉我你的项目目标和需要的人手，我会基于角色模板生成批量建队方案；你确认后我会自动创建 Bot 并拉起项目群、绑定当前分支。'
    }
  ])
  const [input, setInput] = useState('')
  const [proposal, setProposal] = useState<SquadProposal | null>(null)
  const [creating, setCreating] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [selectedRoleDetailId, setSelectedRoleDetailId] = useState<string>(
    SQUAD_ROLE_PRESETS[0]?.templateId ?? 'squad-pm'
  )
  const timelineRef = useRef<HTMLDivElement>(null)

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

  const selectedProjectBranch =
    (proposal?.projectId ? projectBranches.get(proposal.projectId) : undefined) ?? '当前主分支'

  const submitPrompt = (rawText?: string): void => {
    const text = (rawText ?? input).trim()
    if (!text || creating) {
      return
    }
    const now = formatSquadManagerHm()
    const nextProposal = buildSquadProposalFromPrompt(text, projects[0]?.id ?? '')
    const selectedCount = nextProposal.members.filter((m) => m.selected).length
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, sender: 'user', time: now, text },
      {
        id: `hr-${Date.now() + 1}`,
        sender: 'hr',
        time: now,
        text: `已根据你的需求生成批量建队方案（共 ${selectedCount} 个角色），请确认群组名称、绑定项目与成员配置：`
      }
    ])
    setProposal(nextProposal)
    if (!rawText) {
      setInput('')
    }
    requestAnimationFrame(() => {
      if (timelineRef.current) {
        timelineRef.current.scrollTop = timelineRef.current.scrollHeight
      }
    })
  }

  const toggleMember = (templateId: string): void => {
    setProposal((prev) =>
      prev
        ? {
            ...prev,
            members: prev.members.map((m) =>
              m.templateId === templateId ? { ...m, selected: !m.selected } : m
            )
          }
        : null
    )
  }

  const updateMemberAgent = (templateId: string, agent: BotAgent): void => {
    setProposal((prev) =>
      prev
        ? {
            ...prev,
            members: prev.members.map((m) => (m.templateId === templateId ? { ...m, agent } : m))
          }
        : null
    )
  }

  const handleConfirmProposal = async (): Promise<void> => {
    if (!proposal || creating) {
      return
    }
    const chosen = proposal.members.filter((m) => m.selected)
    if (chosen.length < 2) {
      toast.error('创建项目群至少需要保留 2 名角色成员')
      return
    }
    const groupName = proposal.groupName.trim()
    if (!groupName) {
      toast.error('请输入项目群组名称')
      return
    }

    setCreating(true)
    const takenNames = new Set(existingBots.map((bot) => bot.name.toLowerCase()))
    const createdBotIds: string[] = []
    try {
      for (let index = 0; index < chosen.length; index += 1) {
        const role = chosen[index]!
        const uniqueName = makeUniqueSquadBotName(role.name || role.handle, takenNames)
        const template = botTemplate(role.templateId)
        setProgress(`正在创建 @${uniqueName}（${index + 1}/${chosen.length}）…`)
        const created = await createBot(LOCAL_EXECUTION_HOST_ID, {
          name: uniqueName,
          agent: role.agent,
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
        createdBotIds.push(created.id)
      }

      setProgress('正在组建项目特战队群组…')
      const { group } = await callBotGroupRpc<{ group: BotGroup }>(
        { hostId: LOCAL_EXECUTION_HOST_ID },
        'bots.groups.create',
        { name: groupName, botIds: createdBotIds }
      )
      await refreshBotGroups()
      toast.success(`已创建项目群「${group.name}」并拉入 ${createdBotIds.length} 名成员`)
      setProposal(null)
      setCreating(false)
      setProgress(null)
      await openBotGroup(group)
    } catch (err) {
      toast.error(botErrorText(err))
      setCreating(false)
      setProgress(null)
    }
  }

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
                一句话批量组建 / 调整特战队，确认后自动建群绑定当前分支
              </p>
            </div>
          </div>
          <Button type="button" variant="outline" size="xs" onClick={closeSquadManagerPage}>
            <ArrowLeft />
            返回
          </Button>
        </div>

        <div
          ref={timelineRef}
          className="scrollbar-sleek flex-1 space-y-5 overflow-y-auto px-5 py-5"
        >
          {messages.map((m) =>
            m.sender === 'user' ? (
              <div key={m.id} className="mx-auto max-w-3xl">
                <div className="mb-2 text-center font-mono text-[11px] text-muted-foreground">
                  {m.time}
                </div>
                <div className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl rounded-tr-md border border-border bg-secondary px-4 py-2.5 text-[13.5px] leading-relaxed text-foreground">
                    {m.text}
                  </div>
                </div>
              </div>
            ) : (
              <div key={m.id} className="mx-auto max-w-3xl space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="flex size-6 items-center justify-center rounded-lg bg-primary/15 text-[10px] font-bold text-primary">
                    管
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">管理员</span>
                  <span className="font-mono text-[10px] text-muted-foreground/70">{m.time}</span>
                </div>
                <div className="pl-0.5 text-[13.5px] leading-relaxed text-foreground">{m.text}</div>
              </div>
            )
          )}

          {proposal ? (
            <div className="mx-auto max-w-3xl overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
              <div className="border-b border-border bg-secondary/60 px-4 py-3 space-y-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-4 shrink-0 text-primary" />
                  <span className="text-xs font-semibold text-foreground">待确认建队方案</span>
                  <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary">
                    等待确认
                  </span>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input
                    disabled={creating}
                    maxLength={BOT_GROUP_NAME_MAX_LENGTH}
                    value={proposal.groupName}
                    onChange={(e) =>
                      setProposal((prev) => (prev ? { ...prev, groupName: e.target.value } : null))
                    }
                    placeholder="群组名称"
                  />
                  <select
                    disabled={creating}
                    value={proposal.projectId}
                    onChange={(e) =>
                      setProposal((prev) => (prev ? { ...prev, projectId: e.target.value } : null))
                    }
                    className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <option value="">暂不绑定项目（独立文件夹模式）</option>
                    {projects.map((proj) => (
                      <option key={proj.id} value={proj.id}>
                        {proj.displayName}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
                  <GitBranch className="size-3 text-primary" />
                  <span>默认直连分支: {selectedProjectBranch} · 记忆按项目隔离</span>
                </div>
              </div>

              <div className="space-y-2 p-4">
                {proposal.members.map((mb) => (
                  <div
                    key={mb.templateId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/60 bg-secondary/45 px-3 py-2 text-xs"
                  >
                    <label className="flex min-w-0 cursor-pointer items-center gap-2.5">
                      <input
                        type="checkbox"
                        disabled={creating}
                        checked={mb.selected}
                        onChange={() => toggleMember(mb.templateId)}
                        className="accent-primary"
                      />
                      <span className="font-semibold text-foreground">@{mb.name}</span>
                      <span className="text-muted-foreground">{mb.roleTitle}</span>
                    </label>
                    <select
                      disabled={creating || !mb.selected}
                      value={mb.agent}
                      onChange={(e) => {
                        const nextAgent = BOT_AGENTS.find(
                          (candidate) => candidate === e.target.value
                        )
                        if (nextAgent) {
                          updateMemberAgent(mb.templateId, nextAgent)
                        }
                      }}
                      className="h-7 rounded-lg border border-border bg-background px-2 font-mono text-[11px] text-foreground outline-none"
                    >
                      {BOT_AGENTS.map((agent) => (
                        <option key={agent} value={agent}>
                          {botAgentLabel(agent)}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-border px-4 py-3">
                <span className="text-[11px] text-muted-foreground">
                  {progress ??
                    `已选 ${proposal.members.filter((m) => m.selected).length} 名成员（至少 2 名可拉群）`}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={creating}
                    onClick={() => setProposal(null)}
                  >
                    取消方案
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    disabled={creating || proposal.members.filter((m) => m.selected).length < 2}
                    onClick={() => void handleConfirmProposal()}
                  >
                    {creating ? <Loader2 className="animate-spin" /> : null}
                    确认创建并自动拉群
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        <div className="shrink-0 px-5 pt-2 pb-3.5">
          <div className="mx-auto flex max-w-4xl flex-wrap gap-1.5 pb-2">
            {SQUAD_QUICK_EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                type="button"
                disabled={creating}
                onClick={() => submitPrompt(ex.prompt)}
                className="rounded-lg border border-border/70 bg-secondary/70 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                {ex.label}
              </button>
            ))}
          </div>

          <div className="mx-auto max-w-4xl">
            <div className="rounded-2xl border border-border bg-card px-3.5 pt-3 pb-2.5 shadow-sm transition-colors focus-within:border-primary/70">
              <textarea
                rows={2}
                value={input}
                disabled={creating}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !isImeOwnedKeyboardEvent(e)) {
                    e.preventDefault()
                    submitPrompt()
                  }
                }}
                placeholder="描述你的新项目和人手需求（例如：结账页改版，需要 PM、前端、后端和测试），由管理员生成批量建队方案…"
                className="max-h-32 w-full resize-none bg-transparent text-[13px] leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <Folder className="size-3" />
                    全局管理员
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <GitBranch className="size-3" />
                    .mini-squad/ROLES
                  </span>
                </div>
                <Button
                  type="button"
                  variant="composer-primary"
                  size="icon-sm"
                  disabled={!input.trim() || creating}
                  onClick={() => submitPrompt()}
                  aria-label="发送建队需求"
                >
                  <ArrowUp />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <SquadRoleLibraryPanel
        selectedRoleDetailId={selectedRoleDetailId}
        onSelectRoleDetail={setSelectedRoleDetailId}
      />
    </div>
  )
}
