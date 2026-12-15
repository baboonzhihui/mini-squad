import React from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { openBotExecutionDetails } from './bot-project-group-focus'

/** Jumps from a room turn to the member's page, expanding its detail for this group. */
export function BotGroupDetailsButton({
  hostId,
  botId,
  botName,
  groupId
}: {
  hostId: ExecutionHostId
  botId: string
  botName: string
  groupId?: string
}): React.JSX.Element {
  const t = useTranslate()
  const label = t('bots.groups.openExecutionDetails', 'Open @{{name}} execution details', {
    name: botName
  })
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      title={label}
      aria-label={label}
      onClick={() => openBotExecutionDetails(hostId, botId, groupId)}
    >
      <ArrowUpRight className="size-3.5" />
    </Button>
  )
}
