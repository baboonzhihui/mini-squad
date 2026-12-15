import React, { useMemo } from 'react'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { Label } from '@/components/ui/label'

/** Picks the Project a bot group room is bound to; empty keeps a standalone folder room. */
export function BotGroupProjectField({
  value,
  onChange,
  disabled
}: {
  value: string
  onChange: (next: string) => void
  disabled: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const projects = useAppStore((s) => s.projects)
  const sorted = useMemo(
    () => [...projects].sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [projects]
  )
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="bot-group-project">{t('bots.groups.projectLabel', 'Project')}</Label>
      <select
        id="bot-group-project"
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <option value="">{t('bots.groups.projectNone', 'No project (standalone folder)')}</option>
        {sorted.map((project) => (
          <option key={project.id} value={project.id}>
            {project.displayName}
          </option>
        ))}
      </select>
    </div>
  )
}
