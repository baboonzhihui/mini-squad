import {
  missingSquadGroupRoles,
  squadGroupReplier,
  type SquadGroupRole
} from '../../../src/shared/bots/squad-group-roles'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { SettingsNote } from '../settings/settings-screen-frame'
import type { PhoneBot } from './host-bots-operations'

/** What a change to a group's members means: who answers next, and which job nobody does. */
export function MobileBotGroupRoleNotes({
  picked,
  leaving,
  forProject
}: {
  picked: readonly PhoneBot[]
  /** The name of the default replier, when it is being removed. */
  leaving: string | undefined
  forProject: boolean
}) {
  const t = useMobileTranslation()
  const next = squadGroupReplier(picked)
  const missing = forProject && picked.length > 0 ? missingSquadGroupRoles(picked) : []
  const names: Record<SquadGroupRole, string> = {
    lead: t('bots.groups.roles.lead', 'Tech lead'),
    developer: t('bots.groups.roles.developer', 'Developer'),
    tester: t('bots.groups.roles.tester', 'Tester')
  }
  return (
    <>
      {leaving && next ? (
        <SettingsNote>
          {t('bots.groups.replierMoves', '{{next}} will answer in place of {{name}}.', {
            name: leaving,
            next: next.name
          })}
        </SettingsNote>
      ) : null}
      {missing.length > 0 ? (
        <SettingsNote>
          {t('bots.groups.missingRoles', 'Still missing: {{roles}}', {
            roles: missing.map((role) => names[role]).join(t('bots.groups.roleSeparator', ', '))
          })}
        </SettingsNote>
      ) : null}
    </>
  )
}
