// An item's waiting ask as chat's own question card shows it, on the phone's item page and above a
// group's message box on the computer, and the one comment its answers post as.
import type { AskAnswerSelection } from '../native-chat/input/questions/native-chat-ask-answer'
import type { AskPrompt } from '../native-chat/input/questions/native-chat-ask-types'
import { botItemAnswersText } from './bot-item-answer-lines'
import type { BotItemQuestionShape } from './bot-item-ask'

/** `open`: the lines no comment answered yet. */
export type BotItemOpenAsk = { askId: string; shape: BotItemQuestionShape; open: number[] }

export function botItemAskPrompt({ shape, open }: BotItemOpenAsk): AskPrompt {
  return {
    questions: open.map((index) => {
      const decision = shape.decisions[index]!
      return {
        question: decision.question,
        multiSelect: decision.multi === true,
        options: decision.replies.map((reply) => ({
          label: reply.label,
          ...(reply.detail ? { description: reply.detail } : {}),
          ...(reply.recommended ? { recommended: true as const } : {})
        }))
      }
    })
  }
}

/** One comment for the card's answers, each line as a quick reply of its ask writes it, and the open
 *  lines it leaves unanswered. */
export function botItemAskAnswer(
  { shape, open }: BotItemOpenAsk,
  selections: readonly AskAnswerSelection[]
): { text: string; skipped: number[] } {
  const answers = shape.decisions.map((): string | null => null)
  selections.forEach((selection, at) => {
    const index = open[at]!
    const labels = selection.indices.map((pick) => shape.decisions[index]!.replies[pick]!.label)
    const words = [...labels, selection.other?.trim() ?? ''].filter(Boolean).join(', ')
    answers[index] = words || null
  })
  return {
    // One question takes the words alone, as a quick reply sends them.
    text: shape.decisions.length > 1 ? botItemAnswersText(shape, answers) : (answers[0] ?? ''),
    skipped: open.filter((index) => !answers[index])
  }
}
