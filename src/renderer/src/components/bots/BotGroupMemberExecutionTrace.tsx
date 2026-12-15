import React, { useCallback, useMemo, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { botTarget } from '@/lib/bot-hosts'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import type { AgentJournalRenderItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { NativeChatBlock } from '../../../../shared/native-chat/native-chat-types'
import { BotGroupSessionReader, type BotGroupSession } from './BotGroupSessionReader'

const EMPTY_OPERATION_IDS: readonly string[] = []

function blockText(block: NativeChatBlock): string | null {
  return block.type === 'text' ? block.text : null
}

function traceText(item: AgentJournalRenderItem): string | null {
  const body = item.body
  if (body.kind === 'message') {
    return (
      body.blocks
        .map(blockText)
        .filter((text): text is string => Boolean(text && text.trim()))
        .join('\n')
        .trim() || null
    )
  }
  if (body.kind === 'tool-call') {
    return `${body.name} (${body.state})`
  }
  if (body.kind === 'diff') {
    return body.path
  }
  if (body.kind === 'approval') {
    return body.title
  }
  if (body.kind === 'question') {
    return body.question
  }
  if (body.kind === 'status') {
    return body.text
  }
  return null
}

function traceKind(item: AgentJournalRenderItem): string {
  const body = item.body
  if (body.kind === 'message') {
    return body.role
  }
  return body.kind
}

/** A member's real structured turns, tool calls and replies inside one project group. */
export function BotGroupMemberExecutionTrace({
  bot,
  group
}: {
  bot: Bot
  group: BotGroup
}): React.JSX.Element | null {
  const t = useTranslate()
  const member = useMemo(
    () => group.members.find((candidate) => candidate.botId === bot.id) ?? null,
    [group.members, bot.id]
  )
  const [session, setSession] = useState<BotGroupSession | null>(null)
  const report = useCallback((_sessionId: string, next: BotGroupSession | null) => {
    setSession(next)
  }, [])
  const turn = useMemo(
    () =>
      member
        ? { sessionId: member.sessionId, agent: bot.agent, operationIds: EMPTY_OPERATION_IDS }
        : null,
    [member, bot.agent]
  )
  if (!member || !turn) {
    return (
      <p className="px-2 py-1 text-2xs text-muted-foreground">
        {t('bots.projectGroups.notAMember', 'This employee is not in that group any more.')}
      </p>
    )
  }
  const entries = (session?.journalItems ?? []).flatMap((item) => {
    const text = traceText(item)
    return text ? [{ itemId: item.itemId, kind: traceKind(item), text }] : []
  })
  return (
    <div
      className="mt-1 space-y-1 rounded-md border border-border/60 bg-muted/25 p-2"
      data-bot-group-execution-trace={group.id}
    >
      <BotGroupSessionReader target={botTarget(group)} turn={turn} visible report={report} />
      {entries.length === 0 ? (
        <p className="text-2xs text-muted-foreground">
          {t('bots.projectGroups.noTrace', 'No execution steps yet.')}
        </p>
      ) : (
        entries.map((entry) => (
          <div key={entry.itemId} className="flex gap-1.5 text-2xs leading-relaxed">
            <span className="w-14 shrink-0 truncate font-mono text-muted-foreground">
              {entry.kind}
            </span>
            <span className="min-w-0 whitespace-pre-wrap break-words text-foreground">
              {entry.text}
            </span>
          </div>
        ))
      )}
    </div>
  )
}
