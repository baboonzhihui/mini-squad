import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../shared/bot-types'
import { mascotAvatar } from '../../../../shared/bot-avatar'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { BotAvatar } from './BotAvatar'
import { BotPickRow, filterByName } from './BotPickList'
import {
  applySquadProposal,
  type SquadProposal,
  type SquadRoleProfile
} from './squad-manager-contract'
import { addMemberFromRole, SQUAD_MAX_MEMBERS } from './squad-manager-proposal-edit'
import { newSquadProposalId } from './squad-manager-model'
import { useSquadRoles } from './use-squad-roles'

function groupRoleChoices(
  roles: readonly SquadRoleProfile[],
  bots: readonly Bot[],
  projectId: string
) {
  const local = bots.filter(
    (bot) =>
      projectId &&
      bot.hostId === LOCAL_EXECUTION_HOST_ID &&
      bot.projectId === projectId &&
      !bot.systemRole &&
      !bot.paused
  )
  return roles.map((role) => {
    const matches = local.filter((bot) =>
      role.source === 'builtin'
        ? bot.templateId === role.id
        : !bot.templateId && bot.name === role.name
    )
    const existing = matches.length === 1 ? matches[0] : undefined
    const face = {
      id: `role:${role.id}`,
      hostId: LOCAL_EXECUTION_HOST_ID,
      name: role.name,
      avatar: role.mascot ? mascotAvatar(role.mascot) : null
    } as const
    return { role, existing, face }
  })
}

type Choice = ReturnType<typeof groupRoleChoices>[number]

function groupRoleProposal(
  name: string,
  projectId: string,
  choices: Choice[],
  reuse: boolean
): SquadProposal {
  let proposal: SquadProposal = {
    version: 1,
    proposalId: newSquadProposalId(),
    groupName: name.trim(),
    projectId,
    members: []
  }
  for (const { role } of choices) {
    proposal = addMemberFromRole(proposal, role)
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
  const [ids, setIds] = useState<string[]>([])
  const [reuse, setReuse] = useState(true)
  const retry = useRef<{ key: string; proposal: SquadProposal } | null>(null)
  const choices = groupRoleChoices(library.roles, bots, projectId)
  const selected = ids.flatMap((id) => choices.find((choice) => choice.role.id === id) ?? [])
  const faces = selected.map(({ existing, face }) => (reuse && existing ? existing : face))
  const toggle = (id: string) =>
    setIds((current) =>
      current.includes(id) ? current.filter((key) => key !== id) : [...current, id]
    )
  const create = async (name: string) => {
    // A partial attempt can change the roster. Replay its original staffing to resume safely.
    const key = JSON.stringify([name.trim(), projectId, ids, reuse])
    if (retry.current?.key !== key) {
      retry.current = { key, proposal: groupRoleProposal(name, projectId, selected, reuse) }
    }
    return (await applySquadProposal(retry.current.proposal)).group
  }
  return { library, choices, ids, faces, toggle, reuse, setReuse, create }
}

type Picker = ReturnType<typeof useGroupRolePicker>

export function GroupRoleReuse({ picker, disabled }: { picker: Picker; disabled: boolean }) {
  const t = useTranslate()
  if (!picker.choices.some((choice) => choice.existing)) {
    return null
  }
  return (
    <Label variant="dialog-muted">
      <Checkbox
        checked={picker.reuse}
        disabled={disabled}
        onCheckedChange={(checked) => picker.setReuse(checked === true)}
      />
      {t('bots.groups.reuseProjectRoles', 'Reuse matching bots in this project')}
    </Label>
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
  return shown.map(({ role, existing, face }) => {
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
              : t('bots.groups.newRoleBot', 'New')}
          </span>
        }
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => toggle(role.id)}
      />
    )
  })
}
