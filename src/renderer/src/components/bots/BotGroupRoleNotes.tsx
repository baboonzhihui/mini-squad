import type { Bot } from '../../../../shared/bot-types'
import {
  missingSquadGroupRoles,
  squadGroupReplier,
  type SquadGroupRole
} from '../../../../shared/bots/squad-group-roles'
import { useTranslate } from '@/i18n/use-translate'

/** What a change to a group's members means: who answers next, and which job nobody does. */
export function BotGroupRoleNotes({
  picked,
  leaving,
  forProject
}: {
  picked: readonly Bot[]
  /** The name of the default replier, when it is being removed. */
  leaving: string | undefined
  forProject: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const next = squadGroupReplier(picked)
  const missing = forProject && picked.length > 0 ? missingSquadGroupRoles(picked) : []
  const names: Record<SquadGroupRole, string> = {
    lead: t('bots.groups.roles.lead', 'Tech lead'),
    developer: t('bots.groups.roles.developer', 'Developer'),
    tester: t('bots.groups.roles.tester', 'Tester')
  }
  const notes = [
    leaving && next
      ? t('bots.groups.replierMoves', '{{next}} will answer in place of {{name}}.', {
          name: leaving,
          next: next.name
        })
      : null,
    missing.length > 0
      ? t('bots.groups.missingRoles', 'Still missing: {{roles}}', {
          roles: missing.map((role) => names[role]).join(t('bots.groups.roleSeparator', ', '))
        })
      : null
  ].filter((note) => note !== null)
  return notes.length > 0 ? (
    <div className="space-y-1 text-xs text-muted-foreground">
      {notes.map((note) => (
        <p key={note}>{note}</p>
      ))}
    </div>
  ) : null
}
