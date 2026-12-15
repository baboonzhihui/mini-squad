import type { BotGroup } from '../../shared/bots/bot-group'

/** Writes the requested Project binding onto `next`; `undefined` keeps it, `null` unbinds it. */
export function patchBotGroupProjectId(
  next: BotGroup,
  previousProjectId: string | undefined,
  input: string | null | undefined
): void {
  const projectId = input === undefined ? previousProjectId : (input ?? undefined)
  if (projectId) {
    next.projectId = projectId
  } else {
    delete next.projectId
  }
}
