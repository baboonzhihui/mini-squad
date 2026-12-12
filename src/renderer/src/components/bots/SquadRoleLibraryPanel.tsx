import React from 'react'
import { botTemplate, SQUAD_ROLE_PRESETS } from '../../../../shared/bots/bot-templates'
import { botAgentLabel } from './bot-presentation'

export function SquadRoleLibraryPanel({
  selectedRoleDetailId,
  onSelectRoleDetail
}: {
  selectedRoleDetailId: string
  onSelectRoleDetail: (templateId: string) => void
}): React.JSX.Element {
  const activeTemplate = botTemplate(selectedRoleDetailId)
  const defaultAgent =
    SQUAD_ROLE_PRESETS.find((preset) => preset.templateId === activeTemplate?.id)?.defaultAgent ??
    'claude'

  return (
    <aside className="hidden w-80 shrink-0 flex-col border-l border-border bg-worktree-sidebar lg:flex xl:w-[340px]">
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <span className="text-xs font-semibold text-foreground">全局角色模板库</span>
        <span className="font-mono text-[10px] text-muted-foreground">.mini-squad/ROLES/</span>
      </div>
      <div className="scrollbar-sleek flex-1 space-y-2.5 overflow-y-auto p-4">
        {SQUAD_ROLE_PRESETS.map((preset) => {
          const tpl = botTemplate(preset.templateId)
          const active = selectedRoleDetailId === preset.templateId
          return (
            <button
              key={preset.templateId}
              type="button"
              onClick={() => onSelectRoleDetail(preset.templateId)}
              className={`w-full rounded-xl border p-3 text-left transition-colors ${
                active
                  ? 'border-primary/45 bg-primary/10'
                  : 'border-border bg-card hover:bg-secondary/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  @{preset.defaultName} · {tpl?.name ?? preset.defaultName}
                </span>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {preset.templateId.replace('squad-', '')}.md
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                {preset.summary}
              </p>
            </button>
          )
        })}

        {activeTemplate ? (
          <div className="mt-3 space-y-1.5 rounded-xl border border-border bg-secondary/50 p-3 text-[11px]">
            <div className="font-semibold text-foreground">
              角色职责摘要 · {activeTemplate.name}
            </div>
            <p className="leading-relaxed text-muted-foreground">{activeTemplate.does}</p>
            <div className="pt-1 font-mono text-[10px] text-primary">
              默认引擎：{botAgentLabel(defaultAgent)}
            </div>
          </div>
        ) : null}
      </div>
    </aside>
  )
}
