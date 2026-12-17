import React, { useState } from 'react'
import { Loader2 } from 'lucide-react'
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
import { BOT_AGENTS, type BotAgent } from '../../../../shared/bot-types'
import { BOT_MASCOT_IDS, isBotMascotId } from '../../../../shared/bot-avatar'
import { botAgentLabel } from './bot-presentation'
import { squadManagerErrorMessage } from './squad-manager-errors'
import type { SquadRoleProfile } from './squad-manager-contract'
import { SQUAD_ROLE_LIMITS } from './squad-manager-contract'
import {
  makeCustomSquadRoleId,
  parseSquadSkillsText,
  squadHandleError,
  squadSkillsError
} from './squad-manager-model'

export type SquadRoleEditorMode = 'create' | 'edit' | 'copy'

function RoleField({
  label,
  htmlFor,
  hint,
  children
}: {
  label: string
  htmlFor?: string
  hint?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="block text-xs font-medium text-foreground">
        {label}
      </label>
      {children}
      {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

export function SquadRoleEditorDialog({
  mode,
  initialRole,
  existingIds,
  title: titleOverride,
  description: descriptionOverride,
  submitLabel,
  onSubmit,
  onClose
}: {
  mode: SquadRoleEditorMode
  initialRole?: SquadRoleProfile
  existingIds: readonly string[]
  title?: string
  description?: string
  submitLabel?: string
  onSubmit: (role: SquadRoleProfile) => Promise<void>
  onClose: () => void
}): React.JSX.Element {
  const [name, setName] = useState(() => {
    if (mode === 'copy' && initialRole) {
      return `${initialRole.name} 副本`
    }
    return mode === 'edit' ? (initialRole?.name ?? '') : ''
  })
  const [handle, setHandle] = useState(() => {
    if (mode === 'copy' && initialRole) {
      return `${initialRole.handle.slice(0, SQUAD_ROLE_LIMITS.handle - 2)}副本`
    }
    return mode === 'edit' ? (initialRole?.handle ?? '') : ''
  })
  const [purpose, setPurpose] = useState(() => initialRole?.purpose ?? '')
  const [watches, setWatches] = useState(() => initialRole?.watches ?? '')
  const [does, setDoes] = useState(() => initialRole?.does ?? '')
  const [reports, setReports] = useState(() => initialRole?.reports ?? '')
  const [skillsText, setSkillsText] = useState(() => (initialRole?.skills ?? []).join(', '))
  const [defaultAgent, setDefaultAgent] = useState<BotAgent>(
    () => initialRole?.defaultAgent ?? 'claude'
  )
  const [mascot, setMascot] = useState(() => initialRole?.mascot ?? '')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [roleId] = useState(() =>
    mode === 'edit' && initialRole
      ? initialRole.id
      : makeCustomSquadRoleId(initialRole?.id ?? initialRole?.name ?? '', new Set(existingIds))
  )

  const title =
    titleOverride ??
    (mode === 'edit' ? '编辑自定义角色' : mode === 'copy' ? '复制内置角色模板' : '新建自定义角色')
  const description =
    descriptionOverride ??
    (mode === 'copy'
      ? '复制为自定义角色后可修改并保存到全局角色库，内置模板保持不变。'
      : mode === 'edit'
        ? '修改会保存到全局角色库，重启后仍然保留。'
        : '保存到全局角色库，之后可在建队方案与角色库中选用。')

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault()
    if (submitting) {
      return
    }
    const trimmedName = name.trim()
    const trimmedHandle = handle.trim()
    const trimmedPurpose = purpose.trim()
    const skills = parseSquadSkillsText(skillsText)
    if (!trimmedName) {
      setError('请输入角色名称')
      return
    }
    if (trimmedName.length > SQUAD_ROLE_LIMITS.name) {
      setError(`角色名称不能超过 ${SQUAD_ROLE_LIMITS.name} 个字符`)
      return
    }
    if (/\p{Cc}/u.test(trimmedName)) {
      setError('角色名称不能包含控制字符或换行')
      return
    }
    const handleError = squadHandleError(trimmedHandle)
    if (handleError) {
      setError(handleError)
      return
    }
    if (!trimmedPurpose) {
      setError('请输入角色定位 purpose')
      return
    }
    if (trimmedPurpose.length > SQUAD_ROLE_LIMITS.purpose) {
      setError(`角色定位不能超过 ${SQUAD_ROLE_LIMITS.purpose} 个字符`)
      return
    }
    if (/\p{Cc}/u.test(trimmedPurpose)) {
      setError('角色定位不能包含控制字符或换行')
      return
    }
    const optionalFields: [string, string, number][] = [
      ['watches', watches, SQUAD_ROLE_LIMITS.watches],
      ['does', does, SQUAD_ROLE_LIMITS.does],
      ['reports', reports, SQUAD_ROLE_LIMITS.reports]
    ]
    for (const [label, value, max] of optionalFields) {
      const trimmed = value.trim()
      if (trimmed.length > max) {
        setError(`${label} 不能超过 ${max} 个字符`)
        return
      }
      if (/\p{Cc}/u.test(trimmed)) {
        setError(`${label} 不能包含控制字符或换行（请填写单行文本）`)
        return
      }
    }
    const skillsError = squadSkillsError(skills)
    if (skillsError) {
      setError(skillsError)
      return
    }
    const profile: SquadRoleProfile = {
      id: roleId,
      source: 'custom',
      name: trimmedName,
      handle: trimmedHandle,
      purpose: trimmedPurpose,
      ...(watches.trim() ? { watches: watches.trim() } : {}),
      ...(does.trim() ? { does: does.trim() } : {}),
      ...(reports.trim() ? { reports: reports.trim() } : {}),
      skills,
      defaultAgent,
      ...(isBotMascotId(mascot) ? { mascot } : {}),
      ...(mode === 'edit' && initialRole?.summary ? { summary: initialRole.summary } : {}),
      ...(mode === 'edit' && initialRole?.body ? { body: initialRole.body } : {})
    }
    setSubmitting(true)
    setError(null)
    try {
      await onSubmit(profile)
      setSubmitting(false)
    } catch (err) {
      setError(squadManagerErrorMessage(err))
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting) {
          onClose()
        }
      }}
    >
      <DialogContent size="form" scrollable busy={submitting}>
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>

          <div className="grid gap-3 sm:grid-cols-2">
            <RoleField label="角色名称" htmlFor="squad-role-name">
              <Input
                id="squad-role-name"
                value={name}
                maxLength={SQUAD_ROLE_LIMITS.name}
                disabled={submitting}
                onChange={(event) => setName(event.target.value)}
                placeholder="例如：数据分析师"
              />
            </RoleField>
            <RoleField
              label="Handle（@名称）"
              htmlFor="squad-role-handle"
              hint="中文/字母、数字、下划线和连字符"
            >
              <Input
                id="squad-role-handle"
                value={handle}
                maxLength={SQUAD_ROLE_LIMITS.handle}
                disabled={submitting}
                onChange={(event) => setHandle(event.target.value)}
                placeholder="例如：数据分析"
              />
            </RoleField>
          </div>

          <RoleField label="角色定位 purpose" htmlFor="squad-role-purpose">
            <Input
              id="squad-role-purpose"
              value={purpose}
              maxLength={SQUAD_ROLE_LIMITS.purpose}
              disabled={submitting}
              onChange={(event) => setPurpose(event.target.value)}
              placeholder="一句话说明这个角色负责什么"
            />
          </RoleField>

          <div className="grid gap-3 sm:grid-cols-2">
            <RoleField label="关注什么 watches" htmlFor="squad-role-watches">
              <Input
                id="squad-role-watches"
                value={watches}
                maxLength={SQUAD_ROLE_LIMITS.watches}
                disabled={submitting}
                onChange={(event) => setWatches(event.target.value)}
                placeholder="会关注哪些请求、消息或变化"
              />
            </RoleField>
            <RoleField label="汇报什么 reports" htmlFor="squad-role-reports">
              <Input
                id="squad-role-reports"
                value={reports}
                maxLength={SQUAD_ROLE_LIMITS.reports}
                disabled={submitting}
                onChange={(event) => setReports(event.target.value)}
                placeholder="向谁、汇报什么结果"
              />
            </RoleField>
          </div>

          <RoleField label="职责 does" htmlFor="squad-role-does">
            <Input
              id="squad-role-does"
              value={does}
              maxLength={SQUAD_ROLE_LIMITS.does}
              disabled={submitting}
              onChange={(event) => setDoes(event.target.value)}
              placeholder="具体职责与协作方式"
            />
          </RoleField>

          <RoleField
            label="技能 skills"
            htmlFor="squad-role-skills"
            hint="多个技能用逗号分隔；技能名只能使用小写字母、数字和连字符，例如 pr-review-checklist"
          >
            <Input
              id="squad-role-skills"
              value={skillsText}
              disabled={submitting}
              onChange={(event) => setSkillsText(event.target.value)}
              placeholder="技能1, 技能2"
            />
          </RoleField>

          <div className="grid gap-3 sm:grid-cols-2">
            <RoleField label="默认引擎" htmlFor="squad-role-agent">
              <select
                id="squad-role-agent"
                value={defaultAgent}
                disabled={submitting}
                onChange={(event) => {
                  const next = BOT_AGENTS.find((agent) => agent === event.target.value)
                  if (next) {
                    setDefaultAgent(next)
                  }
                }}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {BOT_AGENTS.map((agent) => (
                  <option key={agent} value={agent}>
                    {botAgentLabel(agent)}
                  </option>
                ))}
              </select>
            </RoleField>
            <RoleField label="Mascot（可选）" htmlFor="squad-role-mascot">
              <select
                id="squad-role-mascot"
                value={mascot}
                disabled={submitting}
                onChange={(event) => setMascot(event.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                <option value="">不指定</option>
                {BOT_MASCOT_IDS.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            </RoleField>
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive"
            >
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submitting}
              onClick={onClose}
            >
              取消
            </Button>
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? <Loader2 className="animate-spin" /> : null}
              {submitLabel ?? (mode === 'edit' ? '保存修改' : '保存到角色库')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
