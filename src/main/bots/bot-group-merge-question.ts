// What the owner is asked before a group's work reaches its branch, and what they answered. The answer
// is read from the to-do itself, so a bot can't say yes for them.
import {
  botItemPickedReplies,
  botItemQuestionShape,
  type BotItemAsk
} from '../../shared/bots/bot-item-ask'
import { botItemEventId } from '../../shared/bots/bot-items'
import type { BotGroupMerge } from '../../shared/bots/bot-group-code'
import type { BotItemEventRecord } from './bot-items-schema'

export type MergeQuestionKind = NonNullable<BotGroupMerge['ask']>['kind']

export type MergeAnswer =
  | { state: 'waiting' }
  | { state: 'yes' }
  | { state: 'no'; said: string }
  /** The to-do was closed or is gone, so the question is no longer in front of them. */
  | { state: 'dropped' }

/** The first option of each question is its yes. */
export function mergeQuestion(
  kind: MergeQuestionKind,
  { target, commits, chinese }: { target: string; commits: number; chinese: boolean }
): BotItemAsk {
  const yes = 0
  if (kind === 'merge') {
    return {
      context: chinese
        ? `这个群改好的代码还在它自己的那一份里，${commits} 次提交。合并后就进入 ${target}。`
        : `This group's finished work is still in its own copy (${commits} commits). Merging puts it into ${target}.`,
      questions: [
        {
          prompt: chinese ? `要合并到 ${target} 吗？` : `Merge it into ${target}?`,
          options: chinese
            ? [
                { label: '合并', detail: '有冲突时由群里先解决，再合并。' },
                { label: '先不合并', detail: '改动留在这个群里，随时可以再合并。' }
              ]
            : [
                { label: 'Merge', detail: 'The group settles any conflict first.' },
                { label: 'Not yet', detail: 'The changes stay in this group until you ask again.' }
              ],
          recommended: yes
        }
      ]
    }
  }
  return {
    context: chinese
      ? `合并到 ${target} 时连续两次有冲突，已经停下。两边的代码都没有动。`
      : `Merging into ${target} met a conflict twice, so it stopped. Neither side was changed.`,
    questions: [
      {
        prompt: chinese ? '让群里再解决一次吗？' : 'Let the group try once more?',
        options: chinese
          ? [
              { label: '再试一次' },
              { label: '先停下', detail: '改动留在这个群里，由你决定怎么处理。' }
            ]
          : [
              { label: 'Try again' },
              { label: 'Stop here', detail: 'The changes stay in this group for you to decide.' }
            ],
        recommended: yes
      }
    ]
  }
}

/** Plain agreement typed instead of picked. Anything longer is for the bot to read, never a yes. */
const TYPED_YES =
  /^(?:好|好的|好啊|可以|行|同意|合并|合并吧|合吧|再试一次|ok|okay|yes|merge)[吧。.!！\s]*$/iu

/** What the owner answered to the question event `eventId`. A teammate's words are not the owner's. */
export function readMergeAnswer(
  events: readonly BotItemEventRecord[],
  eventId: number
): Exclude<MergeAnswer, { state: 'dropped' }> {
  const question = events.find((event) => event.id === eventId)
  if (!question) {
    return { state: 'waiting' }
  }
  const shape = botItemQuestionShape(question.data)
  const reply = events.findLast(
    (event) =>
      event.id > eventId &&
      event.kind === 'commented' &&
      event.actor.kind === 'owner' &&
      !event.actor.person &&
      event.data.answers === botItemEventId(eventId)
  )
  if (!reply) {
    return { state: 'waiting' }
  }
  const said = typeof reply.data.text === 'string' ? reply.data.text.trim() : ''
  const [picked] = botItemPickedReplies(shape, reply.data)[0] ?? []
  const agreed = picked
    ? picked.label === shape.decisions[0]?.replies[0]?.label
    : TYPED_YES.test(said)
  return agreed ? { state: 'yes' } : { state: 'no', said }
}
