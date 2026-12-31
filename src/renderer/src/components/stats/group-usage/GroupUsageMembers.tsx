import { useTranslate } from '@/i18n/use-translate'
import { botUsageMissTotal, type BotUsageMember } from '../../../../../shared/bots/bot-group-usage'
import { GroupUsageSection } from './GroupUsageSection'
import { GroupUsageTable } from './GroupUsageTable'
import { memberKey, memberName, spentCells, spentColumns } from './group-usage-rows'
import { cacheMissReasonText } from './group-usage-words'
import { MemberModels } from './MemberModels'

/** One group's bots: what each used, where its cache missed, and what its conversations start with. */
export function GroupUsageMembers({
  members
}: {
  members: readonly BotUsageMember[]
}): React.JSX.Element {
  const t = useTranslate()
  const nameHeading = t('stats.groupUsage.member', 'Bot')
  const misses = members.flatMap((member) =>
    (member.misses ?? []).map((miss, index) => ({ member, miss, index }))
  )
  const starts = members.flatMap((member) => member.starts.map((start) => ({ member, start })))
  return (
    <>
      <GroupUsageSection title={t('stats.groupUsage.bots', 'By bot')}>
        <GroupUsageTable
          nameHeading={nameHeading}
          columns={spentColumns(t, 'missTokens')}
          sortBy="uncached"
          rows={members.map((member) => ({
            key: memberKey(member),
            name: memberName(member, t),
            cells: spentCells(member.tokens, botUsageMissTotal(member.misses)),
            gaps: member.gaps,
            detail: (
              <MemberModels
                agent={member.models[0]?.agent}
                models={member.models.map(({ model }) => model)}
              />
            )
          }))}
        />
      </GroupUsageSection>
      {misses.length > 0 ? (
        <GroupUsageSection
          title={t('stats.groupUsage.misses', 'Cache misses')}
          about={t(
            'stats.groupUsage.missesAbout',
            'Calls after a conversation’s first with over 20k input, less than half of it from the cache.'
          )}
        >
          <GroupUsageTable
            nameHeading={nameHeading}
            columns={[
              { key: 'at', label: t('stats.groupUsage.when', 'When'), kind: 'time' },
              {
                key: 'gap',
                label: t('stats.groupUsage.sinceLast', 'Since the last call'),
                kind: 'duration'
              },
              { key: 'input', label: t('stats.groupUsage.input', 'Total input'), kind: 'tokens' },
              {
                key: 'again',
                label: t('stats.groupUsage.sentAgain', 'Sent again'),
                kind: 'tokens'
              }
            ]}
            sortBy="at"
            rows={misses.map(({ member, miss, index }) => ({
              key: `${memberKey(member)}:${index}`,
              name: memberName(member, t),
              cells: {
                at: miss.at,
                gap: miss.gapMs,
                input: miss.inputTokens,
                again: miss.uncachedInputTokens
              },
              detail: <span className="break-words">{cacheMissReasonText(miss, t)}</span>
            }))}
          />
        </GroupUsageSection>
      ) : null}
      {starts.length > 0 ? (
        <GroupUsageSection
          title={t('stats.groupUsage.starts', 'New conversations')}
          about={t(
            'stats.groupUsage.startsAbout',
            'What a conversation’s first call sends, on average: mostly instructions and tools.'
          )}
        >
          <GroupUsageTable
            nameHeading={nameHeading}
            columns={[
              {
                key: 'conversations',
                label: t('stats.groupUsage.conversations', 'Conversations'),
                kind: 'count'
              },
              {
                key: 'input',
                label: t('stats.groupUsage.startInput', 'First input'),
                kind: 'tokens'
              },
              {
                key: 'uncached',
                label: t('stats.groupUsage.uncached', 'Uncached input'),
                kind: 'tokens'
              }
            ]}
            sortBy="uncached"
            rows={starts.map(({ member, start }) => ({
              key: `${memberKey(member)}:${start.agent}:${start.subagents ?? ''}`,
              name: start.subagents
                ? t('stats.groupUsage.subagentsOf', '{{name}} (subagents)', {
                    name: memberName(member, t)
                  })
                : memberName(member, t),
              cells: {
                conversations: start.conversations,
                input: Math.round(start.inputTokens / start.conversations),
                uncached: Math.round(start.uncachedInputTokens / start.conversations)
              },
              detail: <MemberModels agent={start.agent} />
            }))}
          />
        </GroupUsageSection>
      ) : null}
    </>
  )
}
