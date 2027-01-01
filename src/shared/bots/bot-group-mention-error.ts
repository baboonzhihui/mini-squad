import { BotFailureError } from './bot-failure-copy'

type ErrorNamed = {
  id: string
  name: string
  paused?: boolean
}

const INVALID_MENTION_STOP =
  /[\s,:;!?()[\]{}\u3001-\u3003\u3008-\u301f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff3d\uff5b-\uff65\u2014\u2018-\u201d\u2026]/u
const INVALID_MENTION_MAX_WIDTH = 24

// An unmatched fragment runs to whitespace, so trim at punctuation and cap long Han runs.
function formatInvalidMention(raw: string): string {
  const stop = raw.slice(1).search(INVALID_MENTION_STOP)
  const cut = (stop === -1 ? raw : raw.slice(0, 1 + stop)).replace(/\.+$/u, '')
  if (cut.length <= 1) {
    return raw
  }
  const body = cut.slice(1)
  if (!/\p{Script=Han}/u.test(body)) {
    return cut
  }
  let width = 0
  let kept = ''
  for (const char of body) {
    width += /[\u1100-\uffef]/u.test(char) || char.length > 1 ? 2 : 1
    if (width > INVALID_MENTION_MAX_WIDTH) {
      return `@${kept}…`
    }
    kept += char
  }
  return `@${kept}`
}

function formatMentionList(tokens: readonly string[]): string {
  return [...new Set(tokens)].join(' ')
}

function formatMemberList(members: readonly ErrorNamed[]): string {
  return members.map((member) => `@${member.name}`).join(' ')
}

export function ambiguousMentionError(
  tokens: readonly string[],
  collidingIds: ReadonlySet<string>,
  allMembers: readonly ErrorNamed[]
): BotFailureError {
  const colliding = allMembers.filter((member) => collidingIds.has(member.id))
  return new BotFailureError('groupMentionAmbiguous', {
    mention: formatMentionList(tokens),
    members: formatMemberList(colliding.length > 0 ? colliding : allMembers)
  })
}

export function unavailableMentionError(
  rawTokens: readonly string[],
  allMembers: readonly ErrorNamed[]
): BotFailureError {
  const active = allMembers.filter((member) => !member.paused)
  return new BotFailureError('groupMentionUnavailable', {
    mention: formatMentionList(rawTokens.map(formatInvalidMention)),
    members: formatMemberList(active.length > 0 ? active : allMembers)
  })
}
