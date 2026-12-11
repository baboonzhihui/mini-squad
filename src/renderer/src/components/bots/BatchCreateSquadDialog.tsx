import React, { useState } from 'react'
import { Check, Loader2, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createBot, useBots } from '@/lib/bot-catalog'
import { openBotGroup } from '@/lib/bot-group-catalog'
import { refreshBotGroups } from '@/lib/bot-group-list'
import { callBotGroupRpc } from '@/lib/bot-group-rpc'
import { useAppStore } from '@/store'
import { isBotMascotId, mascotAvatar } from '../../../../shared/bot-avatar'
import { BOT_AGENTS, type BotAgent } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { BOT_GROUP_NAME_MAX_LENGTH } from '../../../../shared/bots/bot-group-pick'
import { proposalSeed } from '../../../../shared/bots/bot-proposal'
import { botTemplate, SQUAD_ROLE_PRESETS } from '../../../../shared/bots/bot-templates'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { botAgentLabel, botErrorText } from './bot-presentation'

type RoleDraft = {
  templateId: string
  handle: string
  name: string
  agent: BotAgent
  summary: string
  enabled: boolean
}

function makeUniqueBotName(base: string, takenLower: Set<string>): string {
  const trimmed = base.trim()
  if (!takenLower.has(trimmed.toLowerCase())) {
    takenLower.add(trimmed.toLowerCase())
    return trimmed
  }
  for (let index = 2; index <= 99; index += 1) {
    const candidate = `${trimmed}-${index}`
    if (!takenLower.has(candidate.toLowerCase())) {
      takenLower.add(candidate.toLowerCase())
      return candidate
    }
  }
  return `${trimmed}-${Date.now().toString(36)}`
}

export function BatchCreateSquadDialog({
  open,
  onOpenChange,
  onCreated
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated?: () => void
}): React.JSX.Element {
  const existingBots = useBots()
  const projects = useAppStore((state) => state.projects)
  const [groupName, setGroupName] = useState('')
  const [projectId, setProjectId] = useState<string>(projects[0]?.id ?? '')
  const [roles, setRoles] = useState<RoleDraft[]>(() =>
    SQUAD_ROLE_PRESETS.map((preset) => ({
      templateId: preset.templateId,
      handle: preset.handle,
      name: preset.defaultName,
      agent: preset.defaultAgent,
      summary: preset.summary,
      enabled: true
    }))
  )
  const [creating, setCreating] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const selectedRoles = roles.filter((role) => role.enabled)
  const canSubmit = !creating && groupName.trim().length > 0 && selectedRoles.length >= 2

  const toggleRole = (templateId: string): void => {
    setRoles((current) =>
      current.map((role) =>
        role.templateId === templateId ? { ...role, enabled: !role.enabled } : role
      )
    )
  }

  const updateRole = (templateId: string, patch: Partial<Pick<RoleDraft, 'name' | 'agent'>>): void => {
    setRoles((current) =>
      current.map((role) => (role.templateId === templateId ? { ...role, ...patch } : role))
    )
  }

  const handleSubmit = async (): Promise<void> => {
    if (!canSubmit) {
      return
    }
    setCreating(true)
    setError(null)
    const takenNames = new Set(existingBots.map((bot) => bot.name.toLowerCase()))
    const createdBotIds: string[] = []
    try {
      for (let index = 0; index < selectedRoles.length; index += 1) {
        const role = selectedRoles[index]!
        const uniqueName = makeUniqueBotName(role.name || role.handle, takenNames)
        const template = botTemplate(role.templateId)
        setProgress(`正在创建 @${uniqueName}（${index + 1}/${selectedRoles.length}）…`)
        const created = await createBot(LOCAL_EXECUTION_HOST_ID, {
          name: uniqueName,
          agent: role.agent,
          ...(projectId ? { projectId } : {}),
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
        {
          name: groupName.trim(),
          botIds: createdBotIds
        }
      )
      await refreshBotGroups()
      toast.success(`已组建特战队「${group.name}」（共 ${createdBotIds.length} 名成员）`)
      onOpenChange(false)
      onCreated?.()
      await openBotGroup(group).catch(() => {})
    } catch (err) {
      setError(botErrorText(err))
      setCreating(false)
      setProgress(null)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!creating) {
          onOpenChange(nextOpen)
        }
      }}
    >
      <DialogContent scrollable className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" />
            管理员 · 一键组建特战队
          </DialogTitle>
          <DialogDescription>
            批量创建角色 Bot 并自动组成项目群组，默认直连绑定项目的当前分支（按需由 Bot 自主创建并清理临时 worktree）。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid gap-1.5">
            <Label htmlFor="squad-group-name">群组名称</Label>
            <Input
              id="squad-group-name"
              autoFocus
              disabled={creating}
              maxLength={BOT_GROUP_NAME_MAX_LENGTH}
              placeholder="例如：结账页改版 / 支付中心特战队"
              value={groupName}
              onChange={(event) => setGroupName(event.target.value)}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="squad-project-select">绑定项目（默认直连当前分支）</Label>
            <select
              id="squad-project-select"
              disabled={creating}
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm text-foreground shadow-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <option value="">暂不绑定项目（独立文件夹模式）</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.displayName}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>战队角色成员（至少选 2 名）</Label>
              <span className="text-xs text-muted-foreground tabular-nums">
                已选 {selectedRoles.length} / {roles.length}
              </span>
            </div>
            <div className="space-y-2">
              {roles.map((role) => (
                <div
                  key={role.templateId}
                  className="flex flex-col gap-2 rounded-lg border border-border/70 bg-foreground/[0.025] p-2.5"
                >
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={creating}
                      onClick={() => toggleRole(role.templateId)}
                      aria-pressed={role.enabled}
                      className={`flex size-4 shrink-0 items-center justify-center rounded border transition-colors ${
                        role.enabled
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-input bg-transparent'
                      }`}
                    >
                      {role.enabled ? <Check className="size-3" /> : null}
                    </button>
                    <Input
                      disabled={creating || !role.enabled}
                      value={role.name}
                      onChange={(event) =>
                        updateRole(role.templateId, { name: event.target.value })
                      }
                      className="h-7 flex-1 text-xs font-medium"
                    />
                    <select
                      disabled={creating || !role.enabled}
                      value={role.agent}
                      onChange={(event) =>
                        updateRole(role.templateId, { agent: event.target.value as BotAgent })
                      }
                      className="h-7 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      {BOT_AGENTS.map((agent) => (
                        <option key={agent} value={agent}>
                          {botAgentLabel(agent)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="pl-6 text-xs text-muted-foreground">{role.summary}</p>
                </div>
              ))}
            </div>
          </div>

          {progress ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              <span>{progress}</span>
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            variant="ghost"
            size="sm"
            disabled={creating}
            onClick={() => onOpenChange(false)}
          >
            取消
          </Button>
          <Button size="sm" disabled={!canSubmit} onClick={() => void handleSubmit()}>
            {creating ? '正在组建…' : `一键组建（${selectedRoles.length} 人）`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
