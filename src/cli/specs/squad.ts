import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const SQUAD_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['squad', 'room', 'start'],
    summary: "Get the folder your group changes its project's code in, made now if it has none",
    usage: 'orca squad room start [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      "Run it from a group member's chat before the group's first code change; discussion needs none.",
      'Prints the folder, its branch, and whether the project’s setup script has finished there.'
    ],
    examples: ['orca squad room start']
  },
  {
    path: ['squad', 'room', 'merge'],
    summary: "Merge your group's committed work into the branch its copy was made from",
    usage:
      'orca squad room merge [--check-head <commit> --check-result <passed|failed|skipped>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'check-head', 'check-result'],
    notes: [
      'The first run asks the owner; run it again once they agreed.',
      "A conflict changes neither side: settle it in the group's copy, commit, and run it again."
    ],
    examples: ['orca squad room merge']
  },
  {
    path: ['squad', 'worktree', 'create'],
    summary: 'Create a temporary isolated git worktree for parallel squad work',
    usage:
      'orca squad worktree create [--repo <path>] --bot <id> --task <id> [--base-branch <branch>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'repo', 'bot', 'task', 'base-branch'],
    notes: [
      'Defaults --repo to the current working directory when omitted.',
      'Returns the isolated worktreePath and temporary branch name for parallel development.'
    ],
    examples: [
      'orca squad worktree create --bot frontend --task fix-checkout --json',
      'orca squad worktree create --repo /path/to/repo --bot backend --task idempotency --base-branch feat/checkout'
    ]
  },
  {
    path: ['squad', 'worktree', 'list'],
    summary: 'List active temporary squad worktrees',
    usage: 'orca squad worktree list [--repo <path>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'repo'],
    examples: ['orca squad worktree list --json', 'orca squad worktree list --repo /path/to/repo']
  },
  {
    path: ['squad', 'worktree', 'merge'],
    summary: 'Merge a temporary squad worktree back into its base branch and clean it up',
    usage: 'orca squad worktree merge --path <worktreePath> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'path'],
    notes: [
      'Serializes the git merge with the repo write-lock queue so concurrent merges never collide.',
      'Commit everything in the worktree first: uncommitted changes, no new commits, or a conflict refuse the merge, change nothing, and exit 1.',
      'On a conflict, merge the target branch inside the worktree, resolve, commit, and run this again.',
      'Automatically removes the temporary worktree and deletes the temporary branch on success.'
    ],
    examples: ['orca squad worktree merge --path /tmp/squad-wt-... --json']
  },
  {
    path: ['squad', 'worktree', 'cleanup'],
    summary:
      'Remove a temporary squad worktree and its temporary branch without merging; its commits are lost',
    usage: 'orca squad worktree cleanup --path <worktreePath> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'path'],
    examples: ['orca squad worktree cleanup --path /tmp/squad-wt-... --json']
  }
]
