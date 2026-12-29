// People and the manager call a model by its name; an engine starts only on its id.
import * as z from 'zod'
import {
  score,
  tokens,
  withBareVersions
} from '../agent-launch/picker/agent-launch-picker-search-words'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

type ListedModel = { id: string; label: string }

/** A model name on a card that names none of its engine's models, or several. */
export const SquadModelIssueSchema = lazyZodSchema(() =>
  z.object({ model: z.string().max(256), like: z.array(z.string().max(256)).max(3) })
)
export type SquadModelIssue = z.infer<typeof SquadModelIssueSchema>

const LIKE_MAX = 3
const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, '')
/** Ids can be ones the engine takes but does not list; a name with spaces never is. */
const ID_SHAPED = /^[\w.:/@[\]-]+$/

const wordsOf = ({ id, label }: ListedModel): string[] =>
  withBareVersions([...new Set(tokens(`${id} ${label}`))])

/** The id of the one listed model `written` names, `written` itself when it may be an unlisted id. */
export function squadModelId(
  written: string,
  models: readonly ListedModel[]
): { id: string } | { issue: SquadModelIssue } {
  const name = plain(written)
  const same =
    models.find((model) => model.id === written) ??
    models.find((model) => plain(model.id) === name || plain(model.label) === name)
  if (same) {
    return { id: same.id }
  }
  const words = tokens(written)
  const ranked = models
    .map((model) => {
      const own = wordsOf(model)
      const hits = words.filter((word) => score(word, own) === 2).length
      return { model, hits, extra: tokens(model.label).length }
    })
    .filter(({ hits }) => hits > 0)
    .toSorted((a, b) => b.hits - a.hits || a.extra - b.extra)
  const full = ranked.filter(({ hits }) => hits === words.length)
  // "DeepSeek 4.1 Flash" means the plain one, not its Fast or Free kin; two plain ones are a question.
  const plainest = full.filter(({ extra }) => extra === full[0].extra)
  if (plainest.length === 1) {
    return { id: plainest[0].model.id }
  }
  if (full.length === 0 && ID_SHAPED.test(written)) {
    return { id: written }
  }
  const like = (full.length > 0 ? full : ranked).slice(0, LIKE_MAX).map(({ model }) => model.label)
  return { issue: { model: written, like } }
}

export function squadModelIssueText({ model, like }: SquadModelIssue): string {
  return like.length > 0
    ? `没有对上模型“${model}”，相近的有：${like.join('、')}。请告诉管家要哪一个`
    : `这个引擎没有模型“${model}”，请换一个`
}
