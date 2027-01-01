// What a member hears back from `start_changes` and `merge_changes`: where to work and what is next.
import type { BotGroupCopy, BotGroupCopySetup } from '../../shared/bots/bot-group-code'
import type { GroupChangesStart } from './bot-group-copy'
import type { GroupMergeOutcome } from './bot-group-merge'
import { finalCheckInstructions } from './bot-group-final-checks'

export function groupCopySetupText({ state, detail }: BotGroupCopySetup): string {
  switch (state) {
    case 'preparing':
    case 'running':
      return "Squad is still installing this project's dependencies there, once for the whole room. Read and edit meanwhile, but don't install them yourself and don't run checks yet: call `start_changes` again to see whether it is done."
    case 'ready':
      return "The project's setup script has run there, so its dependencies are installed. Don't install them again."
    case 'failed':
      return `The project's setup script failed there. One member, whoever needs it first, fixes that in this folder for everyone; tell the others.${detail ? `\nIts last lines:\n${detail}` : ''}`
    case 'skipped':
      return "The project has a setup script, but your owner has not approved it for running unattended, so it did not run. One member, whoever needs dependencies first, installs them once in this folder with the project's own command and tells the others."
    case 'none':
      return `The project has no setup script. If it needs dependencies, the first member who needs them installs them once in this folder and tells the others.${detail ? ` ${detail}` : ''}`
  }
}

const copyFacts = (copy: BotGroupCopy): string =>
  `folder: ${copy.path}\nbranch: ${copy.branch} (made from ${copy.target})`

export function groupChangesStartText(start: GroupChangesStart): string {
  if (start.kind === 'no-project') {
    return 'This room has no project on this computer, so there is nothing to copy. Work where your owner tells you to.'
  }
  if (start.kind === 'in-place') {
    return `Work directly in the project's folder: ${start.path}${
      start.finishing
        ? '\nThis room began this work there before rooms had copies of their own; it gets one for its next work.'
        : ''
    }`
  }
  const { copy } = start
  const left =
    start.made && copy.leftBehind
      ? `\n\nThe project's folder has ${copy.leftBehind} uncommitted file(s), which are NOT in this copy. Before your first change, tell your owner so in one short sentence. If the request is about those changes, stop and ask with \`ask_owner\` whether to commit them first.`
      : ''
  return `${start.made ? 'Made this room its own copy of the project.' : "This room's own copy of the project."}\n${copyFacts(copy)}\n\nEvery member changes, runs and checks the code there, on that branch, and commits there. Never change ${start.projectPath}: other rooms share it.\n\n${groupCopySetupText(copy.setup)}${left}`
}

export function groupMergeText(outcome: GroupMergeOutcome): string {
  switch (outcome.kind) {
    case 'nothing':
      return outcome.why === 'in-place'
        ? "This room works in the project's own folder, so there is nothing to merge."
        : 'This room has no copy of the project yet, so there is nothing to merge.'
    case 'asked':
      return outcome.question === 'merge'
        ? "Nothing is merged yet: your owner sees the question above their message box now. Don't ask it again in your message, and end your turn. Their answer wakes you; if it is yes, call `merge_changes` again."
        : 'Merging met a conflict twice, so it stopped and your owner was asked whether to try again. Neither side was changed. End your turn; their answer wakes you.'
    case 'waiting':
      return 'Your owner has not answered yet. Nothing is merged. End your turn; their answer wakes you.'
    case 'declined':
      return `Your owner did not agree to merge${outcome.said ? `: ${JSON.stringify(outcome.said)}` : ''}. Nothing was merged. Do what they said; once changes are committed and checked, or if they later say to merge, call \`merge_changes\` directly so it asks them formally — never ask whether to merge with \`ask_owner\`.`
    case 'refused':
      return outcome.reason === 'conflict'
        ? `${outcome.message}\nKeep what both sides meant to do, repeat only the checks affected by the changes in this room, then call \`merge_changes\` again; your owner's approval still applies.`
        : outcome.reason === 'blocked'
          ? `${outcome.message}\nTell your owner in plain words that their uncommitted changes in the project's folder would be overwritten, and that they can commit or put those away first. Never touch those files yourself.`
          : outcome.reason === 'empty'
            ? "This room's branch has no commit that is not merged already, so there is nothing to merge. If changes were made somewhere else, find them first."
            : outcome.message
    case 'merged': {
      const check =
        outcome.check === 'deferred'
          ? 'Squad will assign the complete check after the remaining work on this branch settles.'
          : outcome.check === 'complete'
            ? 'This merged commit already has a complete-check assignment or result.'
            : finalCheckInstructions(outcome.check.head)
      return `Merged into ${outcome.target}. This room keeps its copy, now at the merged code, for its next work. Tell your owner it is merged. ${check}`
    }
  }
}
