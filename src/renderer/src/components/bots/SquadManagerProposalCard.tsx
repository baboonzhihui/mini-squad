import React, { useMemo, useState } from 'react'
import { GitBranch, Loader2, Plus, ShieldCheck, UserPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Bot } from '../../../../shared/bot-types'
import { BOT_GROUP_NAME_MAX_LENGTH } from '../../../../shared/bots/bot-group-pick'
import { botAgentLabel } from './bot-presentation'
import { SquadManagerProjectSelect } from './SquadManagerProjectSelect'
import { SquadProposalMemberRow } from './SquadProposalMemberRow'
import { SquadRoleEditorDialog } from './SquadRoleEditorDialog'
import {
  isBuiltinSquadRoleId,
  type SquadProposal,
  type SquadProposalMember,
  type SquadRoleProfile
} from './squad-manager-contract'
import {
  addInlineCustomMember,
  addMemberFromRole,
  memberRoleProfileMatches,
  removeProposalMember,
  SQUAD_MAX_MEMBERS,
  updateProposalMember,
  type SquadProposalValidation
} from './squad-manager-model'

export function SquadManagerProposalCard({
  proposal,
  validation,
  existingBots,
  roles,
  projectBranch,
  applying,
  progress,
  applyError,
  notice,
  fallbackMode,
  sending,
  savingTemplateKeys,
  onChange,
  onApply,
  onCancel,
  onSaveTemplate
}: {
  proposal: SquadProposal
  validation: SquadProposalValidation
  existingBots: readonly Bot[]
  roles: readonly SquadRoleProfile[]
  projectBranch: string
  applying: boolean
  progress: string | null
  applyError: string | null
  notice: string | null
  fallbackMode: boolean
  sending: boolean
  savingTemplateKeys: ReadonlySet<string>
  onChange: (updater: (prev: SquadProposal) => SquadProposal) => void
  onApply: () => void
  onCancel: () => void
  onSaveTemplate: (member: SquadProposalMember) => void
}): React.JSX.Element {
  const [addOpen, setAddOpen] = useState(false)
  const [inlineEditorKey, setInlineEditorKey] = useState<number | null>(null)
  const locked = applying
  const canAddMore = proposal.members.length < SQUAD_MAX_MEMBERS
  const existingIds = useMemo(
    () => [...roles.map((role) => role.id), ...proposal.members.map((member) => member.roleId)],
    [proposal.members, roles]
  )
  const roleById = useMemo(() => new Map(roles.map((role) => [role.id, role])), [roles])

  const addRoleMember = (role: SquadRoleProfile): void => {
    onChange((prev) => addMemberFromRole(prev, role))
  }

  return (
    <div className="mx-auto max-w-3xl overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <div className="space-y-2 border-b border-border bg-secondary/60 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <ShieldCheck className="size-4 shrink-0 text-primary" />
          <span className="text-xs font-semibold text-foreground">可编辑建队方案</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
              applying
                ? 'bg-primary/15 text-primary'
                : fallbackMode
                  ? 'bg-status-warning/20 text-status-warning-foreground'
                  : 'bg-primary/15 text-primary'
            }`}
          >
            {applying ? '创建中…' : fallbackMode ? '关键词降级方案 · 待确认' : '等待确认'}
          </span>
          {fallbackMode ? (
            <span className="text-[10px] text-muted-foreground">非 AI 生成，仅供模板参考</span>
          ) : null}
        </div>

        {proposal.managerSummary ? (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {proposal.managerSummary}
          </p>
        ) : null}

        <div className="grid gap-2 sm:grid-cols-2">
          <Input
            aria-label="群组名称"
            disabled={locked}
            maxLength={BOT_GROUP_NAME_MAX_LENGTH}
            value={proposal.groupName}
            aria-invalid={!proposal.groupName.trim()}
            onChange={(event) => onChange((prev) => ({ ...prev, groupName: event.target.value }))}
            placeholder="群组名称"
          />
          <SquadManagerProjectSelect
            disabled={locked}
            value={proposal.projectId}
            onChange={(projectId) => onChange((prev) => ({ ...prev, projectId }))}
          />
        </div>
        <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
          <GitBranch className="size-3 text-primary" />
          <span>默认直连分支: {projectBranch} · 记忆按项目隔离</span>
        </div>

        {notice ? (
          <p className="rounded-lg border border-status-warning/40 bg-status-warning/10 px-2.5 py-1.5 text-[11px] text-status-warning-foreground">
            {notice}
          </p>
        ) : null}
      </div>

      <div className="space-y-2 p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-muted-foreground">
            成员列表（{proposal.members.length}/{SQUAD_MAX_MEMBERS}，已选 {validation.selectedCount}
            ）
          </span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={locked || !canAddMore}
            onClick={() => setAddOpen((open) => !open)}
          >
            <UserPlus />
            {addOpen ? '收起添加成员' : '添加成员'}
          </Button>
        </div>

        {addOpen ? (
          <div className="space-y-2 rounded-xl border border-dashed border-border bg-secondary/30 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-foreground">
                从角色库 / 内置模板选择
              </span>
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={locked || !canAddMore}
                onClick={() => setInlineEditorKey(Date.now())}
              >
                <Plus />
                行内新建自定义角色
              </Button>
            </div>
            {roles.length === 0 ? (
              <p className="text-[11px] text-muted-foreground">
                角色库为空，可点击「行内新建自定义角色」创建成员。
              </p>
            ) : (
              <div className="grid gap-1.5 sm:grid-cols-2">
                {roles.map((role) => (
                  <button
                    key={role.id}
                    type="button"
                    disabled={locked || !canAddMore}
                    onClick={() => addRoleMember(role)}
                    className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-left transition-colors hover:bg-accent disabled:opacity-50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-foreground">
                        {role.name}{' '}
                        <span className="font-mono text-[10px] text-muted-foreground">
                          @{role.handle}
                        </span>
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] ${
                          role.source === 'builtin'
                            ? 'bg-secondary text-muted-foreground'
                            : 'bg-primary/15 text-primary'
                        }`}
                      >
                        {role.source === 'builtin' ? '内置' : '自定义'}
                      </span>
                    </div>
                    <div className="truncate font-mono text-[10px] text-muted-foreground">
                      {botAgentLabel(role.defaultAgent)} · {role.purpose}
                    </div>
                  </button>
                ))}
              </div>
            )}
            {!canAddMore ? (
              <p className="text-[11px] text-destructive">
                成员数量已达上限（{SQUAD_MAX_MEMBERS} 名）。
              </p>
            ) : null}
            <p className="text-[10px] text-muted-foreground">
              行内自定义角色不会随方案自动写入全局角色库；如需复用，请在成员行点击「保存为角色模板」。
            </p>
          </div>
        ) : null}

        {proposal.members.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-3 text-[11px] text-muted-foreground">
            当前方案没有成员，请点击「添加成员」从角色库选择或行内新建。
          </p>
        ) : null}

        {proposal.members.map((member) => {
          const role = roleById.get(member.roleId)
          const isBuiltinRole = isBuiltinSquadRoleId(member.roleId) || role?.source === 'builtin'
          const inLibrary = role !== undefined
          const isInlineCustom = Boolean(member.customRole) || (!isBuiltinRole && !inLibrary)
          const existingSavedRole = member.customRole
            ? (roleById.get(member.customRole.id) ?? roleById.get(member.roleId) ?? null)
            : null
          const templateSaved =
            isInlineCustom && existingSavedRole !== null
              ? memberRoleProfileMatches(member, existingSavedRole)
              : false
          const templateConflict = isInlineCustom && existingSavedRole !== null && !templateSaved
          return (
            <SquadProposalMemberRow
              key={`${proposal.proposalId}:${member.key}`}
              member={member}
              memberError={validation.memberErrors[member.key]}
              disabled={locked}
              existingBots={existingBots}
              isBuiltinRole={isBuiltinRole}
              canSaveAsTemplate={isInlineCustom}
              templateSaved={templateSaved}
              templateConflict={templateConflict}
              savingTemplate={savingTemplateKeys.has(member.key)}
              onPatch={(patch) => onChange((prev) => updateProposalMember(prev, member.key, patch))}
              onRemove={() => onChange((prev) => removeProposalMember(prev, member.key))}
              onSaveTemplate={() => onSaveTemplate(member)}
            />
          )
        })}
      </div>

      {!validation.valid && !applyError ? (
        <div className="mx-4 mb-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11px] text-destructive">
          <ul className="list-inside list-disc space-y-0.5">
            {validation.errors.slice(0, 4).map((error) => (
              <li key={error}>{error}</li>
            ))}
            {validation.errors.length > 4 ? (
              <li>另有 {validation.errors.length - 4} 项校验未通过</li>
            ) : null}
          </ul>
        </div>
      ) : null}

      {applyError ? (
        <div
          role="alert"
          className="mx-4 mb-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] text-destructive"
        >
          创建失败：{applyError}（方案已保留，可直接重试）
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3">
        <span className="text-[11px] text-muted-foreground">
          {progress ??
            `已选 ${validation.selectedCount} 名成员（至少 2 名可拉群，提交前须选择真实项目且无冲突）`}
        </span>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="xs" disabled={locked} onClick={onCancel}>
            取消方案
          </Button>
          <Button
            type="button"
            size="xs"
            disabled={locked || sending || !validation.valid}
            onClick={onApply}
          >
            {applying ? <Loader2 className="animate-spin" /> : null}
            {applying ? '正在创建…' : '确认创建并自动拉群'}
          </Button>
        </div>
      </div>

      {inlineEditorKey !== null ? (
        <SquadRoleEditorDialog
          key={inlineEditorKey}
          mode="create"
          title="新建行内自定义角色"
          description="加入当前建队方案；需要长期复用时，可再点击成员行的「保存为角色模板」写入全局角色库。"
          submitLabel="添加到方案"
          existingIds={existingIds}
          onSubmit={async (profile) => {
            onChange((prev) => addInlineCustomMember(prev, profile))
            setInlineEditorKey(null)
          }}
          onClose={() => setInlineEditorKey(null)}
        />
      ) : null}
    </div>
  )
}
