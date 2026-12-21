import React, { useMemo, useState } from 'react'
import { Loader2, ShieldCheck, Trash2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { BOT_AGENTS, type BotAgent } from '../../../../shared/bot-types'
import { botAgentLabel } from './bot-presentation'
import {
  SQUAD_ROLE_LIMITS,
  type SquadRoleAction,
  type SquadRoleProfile
} from './squad-manager-contract'
import { parseSquadSkillsText } from './squad-manager-model'
import type { RoleActionValidation } from './use-squad-manager-role-action'

function patchOptionalLine(
  role: SquadRoleProfile,
  key: 'watches' | 'does' | 'reports',
  raw: string
): SquadRoleProfile {
  if (raw.length === 0) {
    const next = { ...role }
    delete next[key]
    return next
  }
  return { ...role, [key]: raw }
}

function SquadRoleUpsertEditor({
  role,
  exists,
  disabled,
  canRemove,
  onChange,
  onRemove
}: {
  role: SquadRoleProfile
  exists: boolean
  disabled: boolean
  canRemove: boolean
  onChange: (nextRole: SquadRoleProfile) => void
  onRemove: () => void
}): React.JSX.Element {
  const [skillsText, setSkillsText] = useState(() => role.skills.join(', '))

  return (
    <div className="space-y-2.5 rounded-xl border border-border bg-secondary/25 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary">
            {exists ? (role.source === 'builtin' ? '更新内置角色' : '更新已有角色') : '新增角色'}
          </span>
          <span className="truncate font-mono text-[11px] text-muted-foreground">{role.id}</span>
        </div>
        {canRemove ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={disabled}
            aria-label={`移除变更 ${role.name}`}
            onClick={onRemove}
          >
            <X className="size-3.5" />
          </Button>
        ) : null}
      </div>

      <div className="grid gap-2 sm:grid-cols-3">
        <label className="space-y-1 text-[11px] text-muted-foreground">
          <span>角色名称</span>
          <Input
            aria-label="角色名称"
            disabled={disabled}
            maxLength={SQUAD_ROLE_LIMITS.name}
            value={role.name}
            onChange={(event) => onChange({ ...role, name: event.target.value })}
          />
        </label>
        <label className="space-y-1 text-[11px] text-muted-foreground">
          <span>Handle（@名称）</span>
          <Input
            aria-label="角色 Handle"
            disabled={disabled}
            maxLength={SQUAD_ROLE_LIMITS.handle}
            value={role.handle}
            onChange={(event) => onChange({ ...role, handle: event.target.value })}
          />
        </label>
        <label className="space-y-1 text-[11px] text-muted-foreground">
          <span>默认引擎</span>
          <select
            aria-label="角色默认引擎"
            disabled={disabled}
            value={role.defaultAgent}
            onChange={(event) => {
              const next = BOT_AGENTS.find((agent: BotAgent) => agent === event.target.value)
              if (next) {
                onChange({ ...role, defaultAgent: next })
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
        </label>
      </div>

      <label className="block space-y-1 text-[11px] text-muted-foreground">
        <span>角色定位</span>
        <Input
          aria-label="角色定位"
          disabled={disabled}
          maxLength={SQUAD_ROLE_LIMITS.purpose}
          value={role.purpose}
          onChange={(event) => onChange({ ...role, purpose: event.target.value })}
        />
      </label>

      <label className="block space-y-1 text-[11px] text-muted-foreground">
        <span>职责 does</span>
        <Input
          aria-label="角色职责"
          disabled={disabled}
          maxLength={SQUAD_ROLE_LIMITS.does}
          value={role.does ?? ''}
          onChange={(event) => onChange(patchOptionalLine(role, 'does', event.target.value))}
          placeholder="具体职责与协作方式（可选）"
        />
      </label>

      <div className="grid gap-2 sm:grid-cols-2">
        <label className="space-y-1 text-[11px] text-muted-foreground">
          <span>关注 watches</span>
          <Input
            aria-label="角色关注"
            disabled={disabled}
            maxLength={SQUAD_ROLE_LIMITS.watches}
            value={role.watches ?? ''}
            onChange={(event) => onChange(patchOptionalLine(role, 'watches', event.target.value))}
            placeholder="关注的消息或节点（可选）"
          />
        </label>
        <label className="space-y-1 text-[11px] text-muted-foreground">
          <span>汇报 reports</span>
          <Input
            aria-label="角色汇报"
            disabled={disabled}
            maxLength={SQUAD_ROLE_LIMITS.reports}
            value={role.reports ?? ''}
            onChange={(event) => onChange(patchOptionalLine(role, 'reports', event.target.value))}
            placeholder="向谁汇报什么结果（可选）"
          />
        </label>
      </div>

      <label className="block space-y-1 text-[11px] text-muted-foreground">
        <span>默认模型（可选，仅新建时使用）</span>
        <Input
          aria-label="角色默认模型"
          disabled={disabled}
          maxLength={SQUAD_ROLE_LIMITS.defaultModel}
          value={role.defaultModel ?? ''}
          onChange={(event) => {
            const next = event.target.value
            const { defaultModel: _current, ...rest } = role
            onChange(next.trim() ? { ...rest, defaultModel: next } : rest)
          }}
          placeholder="留空则使用引擎默认模型；用户可手动指定其他模型"
        />
      </label>

      <label className="block space-y-1 text-[11px] text-muted-foreground">
        <span>技能 skills（逗号分隔）</span>
        <Input
          aria-label="角色技能"
          disabled={disabled}
          value={skillsText}
          onChange={(event) => {
            const raw = event.target.value
            setSkillsText(raw)
            onChange({ ...role, skills: parseSquadSkillsText(raw) })
          }}
          placeholder="例如：status-brief, spec-format"
        />
      </label>
    </div>
  )
}

export function SquadManagerRoleActionCard({
  roleAction,
  validation,
  roles,
  applying,
  applyError,
  sending,
  onUpdateRole,
  onRemoveOperation,
  onApply,
  onCancel
}: {
  roleAction: SquadRoleAction
  validation: RoleActionValidation
  roles: readonly SquadRoleProfile[]
  applying: boolean
  applyError: string | null
  sending: boolean
  onUpdateRole: (index: number, nextRole: SquadRoleProfile) => void
  onRemoveOperation: (index: number) => void
  onApply: () => void
  onCancel: () => void
}): React.JSX.Element {
  const roleById = useMemo(() => new Map(roles.map((role) => [role.id, role])), [roles])
  const hasDelete = roleAction.operations.some((op) => op.action === 'delete')
  const canRemove = roleAction.operations.length > 1

  return (
    <div className="mx-auto max-w-3xl overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <div className="space-y-1.5 border-b border-border bg-secondary/60 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <ShieldCheck className="size-4 shrink-0 text-primary" />
          <span className="text-xs font-semibold text-foreground">可编辑角色模板变更</span>
          <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary">
            {applying ? '保存中…' : '等待确认'}
          </span>
        </div>
        {roleAction.summary ? (
          <p className="text-[11px] leading-relaxed text-muted-foreground">{roleAction.summary}</p>
        ) : null}
      </div>

      <div className="space-y-2.5 p-4">
        {roleAction.operations.map((op, index) => {
          if (op.action === 'upsert') {
            return (
              <SquadRoleUpsertEditor
                key={`${roleAction.actionId}:${op.role.id}`}
                role={op.role}
                exists={roleById.has(op.role.id)}
                disabled={applying}
                canRemove={canRemove}
                onChange={(nextRole) => onUpdateRole(index, nextRole)}
                onRemove={() => onRemoveOperation(index)}
              />
            )
          }
          const existing = roleById.get(op.roleId)
          return (
            <div
              key={`${roleAction.actionId}:del:${op.roleId}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
            >
              <div className="flex min-w-0 items-center gap-2">
                <Trash2 className="size-3.5 shrink-0" />
                <span className="break-words">
                  删除自定义角色：
                  {existing ? `${existing.name} @${existing.handle} ` : ''}
                  <code className="font-mono text-[11px]">{op.roleId}</code>
                  {!existing ? '（当前角色库中未找到，确认后跳过）' : ''}
                </span>
              </div>
              {canRemove ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={applying}
                  onClick={() => onRemoveOperation(index)}
                >
                  移除
                </Button>
              ) : null}
            </div>
          )
        })}
      </div>

      {!validation.valid && !applyError ? (
        <div className="mx-4 mb-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11px] text-destructive">
          <ul className="list-inside list-disc space-y-0.5">
            {validation.errors.slice(0, 4).map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {applyError ? (
        <div
          role="alert"
          className="mx-4 mb-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] text-destructive"
        >
          保存失败：{applyError}（变更已保留，可直接重试）
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3">
        <span className="text-[11px] text-muted-foreground">
          仅更新全局角色模板库，不会创建 Bot 或项目群
        </span>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="xs" disabled={applying} onClick={onCancel}>
            取消
          </Button>
          <Button
            type="button"
            size="xs"
            disabled={applying || sending || !validation.valid}
            onClick={onApply}
          >
            {applying ? <Loader2 className="animate-spin" /> : null}
            {applying ? '正在保存…' : hasDelete ? '确认应用角色变更' : '确认保存到角色库'}
          </Button>
        </div>
      </div>
    </div>
  )
}
