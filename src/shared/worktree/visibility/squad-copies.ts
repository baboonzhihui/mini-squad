import { normalizeRuntimePathForComparison } from '../../file-access/cross-platform-path'

/** `<project>/.squad/worktrees/<name>`: a copy Squad made for a group or a bot. It is shown in the
 *  group that uses it, never as a workspace of its own, whatever the visibility settings say. */
export function isSquadCopyPath(worktreePath: string): boolean {
  return /\/\.squad\/worktrees\/[^/]+$/.test(
    normalizeRuntimePathForComparison(worktreePath).replace(/\/+$/, '')
  )
}
