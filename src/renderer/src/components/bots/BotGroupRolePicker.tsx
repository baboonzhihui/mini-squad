import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type { Bot } from '../../../../shared/bot-types'
import { BotAvatar } from './BotAvatar'
import { BotPickRow, filterByName } from './BotPickList'
import { groupRoleChoices, type GroupRoleChoice } from './bot-group-role-choices'
import { applySquadProposal, type SquadProposal } from './squad-manager-contract'
import { addMemberFromRole, SQUAD_MAX_MEMBERS } from './squad-manager-proposal-edit'
import { newSquadProposalId } from './squad-manager-model'
import { useSquadRoles } from './use-squad-roles'

function groupRoleProposal(
  name: string,
  projectId: string,
  choices: GroupRoleChoice[],
  reuse: boolean
): SquadProposal {
  let proposal: SquadProposal = {
    version: 1,
    proposalId: newSquadProposalId(),
    groupName: name.trim(),
    projectId,
    members: []
  }
  for (const { role, existing, newName } of choices) {
    const name = reuse && existing ? role.name : newName
    proposal = addMemberFromRole(proposal, { ...role, name })
  }
  return {
    ...proposal,
    members: proposal.members.map((member, index) => {
      const existing = choices[index].existing
      return {
        ...member,
        key: `role-${index + 1}`,
        staffing: reuse && existing ? { mode: 'reuse', botId: existing.id } : { mode: 'new' }
      }
    })
  }
}

export function useGroupRolePicker(enabled: boolean, projectId: string, bots: readonly Bot[]) {
  const library = useSquadRoles(enabled)
  const projects = useAppStore((state) => state.projects)
  const [ids, setIds] = useState<string[]>([])
  const [reuse, setReuse] = useState(true)
  const retry = useRef<{ key: string; proposal: SquadProposal } | null>(null)
  const choices = groupRoleChoices(library.roles, bots, projects, projectId)
  const selected = ids.flatMap((id) => choices.find((choice) => choice.role.id === id) ?? [])
  const faces = selected.map(({ existing, face }) => (reuse && existing ? existing : face))
  const toggle = (id: string) =>
    setIds((current) =>
      current.includes(id) ? current.filter((key) => key !== id) : [...current, id]
    )
  const pickAll = (shown: readonly string[], on: boolean) =>
    setIds((current) =>
      on
        ? [...new Set([...current, ...shown])].slice(0, SQUAD_MAX_MEMBERS)
        : current.filter((id) => !shown.includes(id))
    )
  const create = async (name: string) => {
    // A partial attempt can change the roster. Replay its original staffing to resume safely.
    const key = JSON.stringify([name.trim(), projectId, ids, reuse])
    if (retry.current?.key !== key) {
      retry.current = { key, proposal: groupRoleProposal(name, projectId, selected, reuse) }
    }
    return (await applySquadProposal(retry.current.proposal)).group
  }
  return { library, choices, ids, faces, toggle, pickAll, reuse, setReuse, create }
}

type Picker = ReturnType<typeof useGroupRolePicker>

/** The reuse switch, and picking every listed role at once (following the filter). */
export function GroupRoleBar({
  picker,
  query,
  disabled
}: {
  picker: Picker
  query: string
  disabled: boolean
}) {
  const t = useTranslate()
  const { library, choices, ids, pickAll, reuse, setReuse } = picker
  const shown = filterByName(choices, query, ({ role }) => role.name).map(({ role }) => role.id)
  if (library.loading || library.error || choices.length === 0) {
    return null
  }
  const full = ids.length >= SQUAD_MAX_MEMBERS && shown.some((id) => ids.includes(id))
  const all = full || (shown.length > 0 && shown.every((id) => ids.includes(id)))
  return (
    <div className="flex items-center gap-2">
      {choices.some((choice) => choice.existing) ? (
        <Label variant="dialog-muted">
          <Checkbox
            checked={reuse}
            disabled={disabled}
            onCheckedChange={(checked) => setReuse(checked === true)}
          />
          {t('bots.groups.reuseProjectRoles', 'Reuse matching bots')}
        </Label>
      ) : null}
      <Button
        variant="ghost"
        size="xs"
        className="ml-auto"
        disabled={disabled || shown.length === 0}
        onClick={() => pickAll(shown, !all)}
      >
        {all
          ? t('bots.groups.clearRoles', 'Deselect all')
          : t('bots.groups.pickAllRoles', 'Select all')}
      </Button>
    </div>
  )
}

export function BotGroupRoleRows({
  picker,
  query,
  disabled
}: {
  picker: Picker
  query: string
  disabled: boolean
}) {
  const t = useTranslate()
  const { library, choices, ids, toggle, reuse } = picker
  if (library.loading) {
    return (
      <p role="status" className="p-2 text-xs text-muted-foreground">
        {t('bots.groups.loadingRoles', 'Loading roles…')}
      </p>
    )
  }
  if (library.error) {
    return (
      <div className="flex items-center justify-between gap-2 p-2 text-xs">
        <span role="alert" className="text-destructive">
          {library.error}
        </span>
        <Button variant="outline" size="sm" onClick={() => void library.refresh()}>
          {t('bots.groups.retryRoles', 'Retry')}
        </Button>
      </div>
    )
  }
  const shown = filterByName(choices, query, ({ role }) => role.name)
  if (!shown.length) {
    return (
      <p role="status" className="p-2 text-xs text-muted-foreground">
        {t('bots.search.noMatches', 'No matches')}
      </p>
    )
  }
  return shown.map(({ role, existing, newName, face }) => {
    const checked = ids.includes(role.id)
    const bot = reuse ? existing : undefined
    return (
      <BotPickRow
        key={role.id}
        role="checkbox"
        aria-checked={checked}
        disabled={disabled || (!checked && ids.length >= SQUAD_MAX_MEMBERS)}
        picture={<BotAvatar bot={bot ?? face} className="size-6 rounded-md text-xs" />}
        name={role.name}
        detail={role.purpose}
        indicator="checkbox"
        on={checked}
        trailing={
          <span className="max-w-28 truncate text-xs text-muted-foreground">
            {bot
              ? t('bots.groups.reuseRoleBot', 'Reuse {{name}}', { name: bot.name })
              : newName === role.name
                ? t('bots.groups.newRoleBot', 'New')
                : t('bots.groups.newRoleBotNamed', 'New: {{name}}', { name: newName })}
          </span>
        }
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => toggle(role.id)}
      />
    )
  })
}
