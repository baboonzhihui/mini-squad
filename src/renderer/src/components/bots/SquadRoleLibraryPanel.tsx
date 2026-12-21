import React, { useMemo, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { botAgentLabel } from './bot-presentation'
import { squadManagerErrorMessage } from './squad-manager-errors'
import {
  builtinSquadRoleProfile,
  isBuiltinSquadRoleModified,
  type SquadRoleProfile
} from './squad-manager-contract'
import { SquadRoleEditorDialog, type SquadRoleEditorMode } from './SquadRoleEditorDialog'

type EditorState = {
  key: number
  mode: SquadRoleEditorMode
  role?: SquadRoleProfile
}

export function SquadRoleLibraryPanel({
  roles,
  loading,
  error,
  onRetry,
  onSaveRole,
  onDeleteRole,
  onUseRole
}: {
  roles: readonly SquadRoleProfile[]
  loading: boolean
  error: string | null
  onRetry: () => void
  onSaveRole: (role: SquadRoleProfile) => Promise<void>
  onDeleteRole: (id: string) => Promise<void>
  onUseRole?: (role: SquadRoleProfile) => void
}): React.JSX.Element {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [confirmResetId, setConfirmResetId] = useState<string | null>(null)
  const [resettingId, setResettingId] = useState<string | null>(null)
  const existingIds = useMemo(() => roles.map((role) => role.id), [roles])
  const activeRole = expandedId ? (roles.find((role) => role.id === expandedId) ?? null) : null

  const openEditor = (mode: SquadRoleEditorMode, role?: SquadRoleProfile): void => {
    setEditor({ key: Date.now(), mode, role })
  }

  const handleSave = async (role: SquadRoleProfile): Promise<void> => {
    await onSaveRole(role)
    setExpandedId(role.id)
    setEditor(null)
    toast.success('角色模板已保存到全局角色库')
  }

  const handleReset = async (role: SquadRoleProfile): Promise<void> => {
    const defaultRole = builtinSquadRoleProfile(role.id)
    if (!defaultRole || resettingId) {
      return
    }
    setResettingId(role.id)
    try {
      await onSaveRole(defaultRole)
      setConfirmResetId(null)
      toast.success(`已恢复内置角色「${defaultRole.name}」默认模板`)
    } catch (err) {
      toast.error(squadManagerErrorMessage(err))
    } finally {
      setResettingId(null)
    }
  }

  const handleDelete = async (role: SquadRoleProfile): Promise<void> => {
    if (role.source !== 'custom' || deletingId) {
      return
    }
    setDeletingId(role.id)
    try {
      await onDeleteRole(role.id)
      if (expandedId === role.id) {
        setExpandedId(null)
      }
      setConfirmDeleteId(null)
      toast.success(`已删除自定义角色「${role.name}」`)
    } catch (err) {
      toast.error(squadManagerErrorMessage(err))
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <aside className="hidden w-80 shrink-0 flex-col border-l border-border bg-worktree-sidebar lg:flex xl:w-[340px]">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-foreground">全局角色模板库</div>
          <div className="truncate text-[10px] text-muted-foreground">
            内置与自定义角色均可编辑 · 全局保存
          </div>
        </div>
      </div>

      <div className="scrollbar-sleek flex-1 space-y-2.5 overflow-y-auto p-4">
        {loading && roles.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            正在加载全局角色库…
          </div>
        ) : null}

        {error ? (
          <div className="space-y-2 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
            <p className="break-words">角色库加载失败：{error}</p>
            <Button type="button" variant="outline" size="xs" onClick={onRetry}>
              <RefreshCw />
              重试
            </Button>
          </div>
        ) : null}

        {!loading && !error && roles.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
            角色库为空，可通过左侧管理员 AI 对话维护角色模板。
          </p>
        ) : null}

        {roles.map((role) => {
          const active = activeRole?.id === role.id
          const isBuiltin = role.source === 'builtin'
          const modified = isBuiltinSquadRoleModified(role)
          const summary = role.summary?.trim() || role.purpose
          return (
            <div
              key={role.id}
              className={`rounded-xl border transition-colors ${
                active
                  ? 'border-primary/45 bg-primary/10'
                  : 'border-border bg-card hover:bg-secondary/60'
              }`}
            >
              <button
                type="button"
                aria-expanded={active}
                onClick={() => {
                  setExpandedId((current) => (current === role.id ? null : role.id))
                  setConfirmDeleteId(null)
                }}
                className={`w-full p-3 text-left ${active ? 'rounded-t-xl' : 'rounded-xl'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-xs font-semibold text-foreground">
                    {role.name}{' '}
                    <span className="font-mono text-[10px] text-muted-foreground">
                      @{role.handle}
                    </span>
                  </span>
                  <div className="flex shrink-0 items-center gap-1">
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                        isBuiltin
                          ? 'bg-secondary text-muted-foreground'
                          : 'bg-primary/15 text-primary'
                      }`}
                    >
                      {isBuiltin ? '内置' : '自定义'}
                    </span>
                    {modified ? (
                      <span className="shrink-0 rounded-full bg-status-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-status-warning-foreground">
                        已修改
                      </span>
                    ) : null}
                    {active ? (
                      <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                  </div>
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                  {summary}
                </p>
                <div className="mt-1.5 font-mono text-[10px] text-muted-foreground">
                  默认引擎：{botAgentLabel(role.defaultAgent)}
                  {role.defaultModel ? ` · 默认模型 ${role.defaultModel}` : ''}
                  {role.skills.length > 0 ? ` · 技能 ${role.skills.length}` : ''}
                </div>
              </button>

              {active ? (
                <div className="space-y-2 border-t border-border/70 px-3 py-2">
                  <div className="space-y-1 text-[11px] leading-relaxed text-muted-foreground">
                    <p>
                      <span className="font-medium text-foreground">定位：</span>
                      {role.purpose}
                    </p>
                    {role.does ? (
                      <p>
                        <span className="font-medium text-foreground">职责：</span>
                        {role.does}
                      </p>
                    ) : null}
                    {role.watches ? (
                      <p>
                        <span className="font-medium text-foreground">关注：</span>
                        {role.watches}
                      </p>
                    ) : null}
                    {role.reports ? (
                      <p>
                        <span className="font-medium text-foreground">汇报：</span>
                        {role.reports}
                      </p>
                    ) : null}
                    {role.skills.length > 0 ? (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {role.skills.map((skill) => (
                          <span
                            key={skill}
                            className="rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-foreground"
                          >
                            {skill}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {confirmDeleteId === role.id ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive">
                      <span>确认删除自定义角色「{role.name}」？</span>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={deletingId === role.id}
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          取消
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="xs"
                          disabled={deletingId === role.id}
                          onClick={() => void handleDelete(role)}
                        >
                          {deletingId === role.id ? <Loader2 className="animate-spin" /> : null}
                          删除
                        </Button>
                      </div>
                    </div>
                  ) : confirmResetId === role.id ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-status-warning/40 bg-status-warning/10 px-2 py-1.5 text-[11px] text-status-warning-foreground">
                      <span>确认恢复内置角色「{role.name}」默认模板？</span>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          disabled={resettingId === role.id}
                          onClick={() => setConfirmResetId(null)}
                        >
                          取消
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={resettingId === role.id}
                          onClick={() => void handleReset(role)}
                        >
                          {resettingId === role.id ? <Loader2 className="animate-spin" /> : null}
                          确认恢复
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {onUseRole ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="secondary"
                          onClick={() => onUseRole(role)}
                        >
                          <Plus />
                          加入方案
                        </Button>
                      ) : null}
                      {isBuiltin ? (
                        <>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => openEditor('edit', role)}
                          >
                            <Pencil />
                            编辑
                          </Button>
                          {modified ? (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={resettingId !== null}
                              onClick={() => setConfirmResetId(role.id)}
                            >
                              <RefreshCw />
                              恢复默认
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => openEditor('copy', role)}
                          >
                            <Copy />
                            复制为自定义
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => openEditor('edit', role)}
                          >
                            <Pencil />
                            编辑
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => openEditor('copy', role)}
                          >
                            <Copy />
                            复制
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost-destructive"
                            disabled={deletingId !== null}
                            onClick={() => setConfirmDeleteId(role.id)}
                          >
                            <Trash2 />
                            删除
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>

      {editor ? (
        <SquadRoleEditorDialog
          key={editor.key}
          mode={editor.mode}
          initialRole={editor.role}
          existingIds={existingIds}
          onSubmit={handleSave}
          onClose={() => setEditor(null)}
        />
      ) : null}
    </aside>
  )
}
