// The manager writes bots and projects by name: a smaller model copies a long id wrong. The card the
// owner confirms holds their ids.
import type { Bot } from '../../shared/bot-types'
import { squadProposalSource } from '../../shared/bots/squad-source-link'
import { botMentionNames } from '../../shared/bots/bot-mention-names'
import type { SquadManagerReplyParsed } from '../../shared/bots/squad-manager-reply'

type Named = { id: string; names: readonly string[] }

function idOf(entries: readonly Named[], written: string): string {
  const key = written.trim().replace(/^@/, '').toLowerCase()
  return (
    (
      entries.find((entry) => entry.id === written) ??
      entries.find((entry) => entry.names[0].toLowerCase() === key) ??
      entries.find((entry) => entry.names.some((name) => name.toLowerCase() === key))
    )?.id ?? written
  )
}

/** A name nothing has stays as written, for the card to say so. */
export function withCardIds(
  reply: SquadManagerReplyParsed,
  bots: readonly Pick<Bot, 'id' | 'name' | 'handle' | 'templateId'>[],
  projects: readonly { id: string; displayName: string }[],
  /** What the owner said in this talk, newest last. */
  ownerMessages: readonly string[] = []
): SquadManagerReplyParsed {
  const botEntries = bots.map((bot) => ({ id: bot.id, names: botMentionNames(bot) }))
  const projectEntries = projects.map(({ id, displayName }) => ({ id, names: [displayName] }))
  const { proposal, botAction } = reply
  return {
    ...reply,
    ...(proposal
      ? {
          proposal: {
            ...proposal,
            projectId: idOf(projectEntries, proposal.projectId),
            sourceUrl: squadProposalSource(proposal.sourceUrl, ownerMessages),
            members: proposal.members.map((member) =>
              member.kind === 'existing'
                ? { ...member, botId: idOf(botEntries, member.botId) }
                : member
            )
          }
        }
      : {}),
    ...(botAction
      ? {
          botAction: {
            ...botAction,
            operations: botAction.operations.map((operation) =>
              operation.action === 'create'
                ? operation
                : { ...operation, botId: idOf(botEntries, operation.botId) }
            )
          }
        }
      : {})
  }
}
