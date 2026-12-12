import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const SQUAD_COMMAND_SPECS: CommandSpec[] = [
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
      'Automatically removes the temporary worktree and deletes the temporary branch on success.'
    ],
    examples: ['orca squad worktree merge --path /tmp/mini-squad-wt-... --json']
  },
  {
    path: ['squad', 'worktree', 'cleanup'],
    summary: 'Remove a temporary squad worktree and its temporary branch without merging',
    usage: 'orca squad worktree cleanup --path <worktreePath> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'path'],
    examples: ['orca squad worktree cleanup --path /tmp/mini-squad-wt-... --json']
  }
]
