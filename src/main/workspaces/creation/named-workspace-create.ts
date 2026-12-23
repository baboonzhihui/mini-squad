import type { Repo } from '../../../shared/repository/repo-types'
import { getRepoHostIdentity } from '../../../shared/repository/repo-host-identity'
import { readAllWorktreeMetaForRepo } from '../../persistence/host-qualified-worktree-meta'
import { withProjectWorktreeCreate } from './worktree-create-in-flight'

const creating = new Set<string>()

function nameKey(value: string): string {
  return value.trim().normalize('NFC').toLowerCase()
}

export async function withNamedWorkspaceCreate<T>(
  store: Parameters<typeof readAllWorktreeMetaForRepo>[0],
  repo: Repo,
  request: { name: string; displayName?: string; nameWasGenerated?: boolean },
  create: () => Promise<T>
): Promise<T> {
  if (!request.name?.trim() || request.nameWasGenerated) {
    throw new Error('A workspace name is required.')
  }
  const label = request.displayName?.trim() || request.name.trim()
  const key = nameKey(label)
  const identity = JSON.stringify([getRepoHostIdentity(repo), key])
  const existing = readAllWorktreeMetaForRepo(store, repo)
  if (
    creating.has(identity) ||
    Object.values(existing).some((meta) => meta.displayName && nameKey(meta.displayName) === key)
  ) {
    throw new Error(`A workspace named "${label}" already exists in this project.`)
  }
  creating.add(identity)
  try {
    return await withProjectWorktreeCreate(repo, create)
  } finally {
    creating.delete(identity)
  }
}
