import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAppStore } from '@/store'
import { useBotGroups } from '@/lib/bot-group-list'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import type { BotGroup } from '../../../../../../shared/bots/bot-group'
import { mapWithConcurrency } from '../../../../../../shared/concurrency/map-with-concurrency'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { hasRuntimeRpcErrorCode } from '../../../../../../shared/remote-runtime/rpc/runtime-rpc-error-code'
import { isFolderRepo } from '../../../../../../shared/repository/repo-kind'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { CleanupGroup, CleanupProject } from '../../../../../../shared/squad/cleanup-overview'

/** A project with many worktrees takes git a while. */
const READ_TIMEOUT_MS = 5 * 60_000
const PROJECTS_AT_ONCE = 2

export type CleanupProjectOnHost = { repo: Repo; project: CleanupProject }

export type CleanupOverview = {
  hostId: ExecutionHostId
  groups: readonly BotGroup[]
  codeByGroup: ReadonlyMap<string, CleanupGroup>
  projects: readonly CleanupProjectOnHost[]
  /** Projects whose worktrees and branches couldn't be read. */
  unread: readonly Repo[]
  reading: boolean
  refreshGroups: () => Promise<void>
  refreshProject: (repoId: string) => Promise<void>
}

type ReadProject = CleanupProject | 'failed' | 'unsupported'

/** Everything the page shows of one host: its groups' code, and what its projects still hold. */
export function useCleanupOverview(owner: RuntimeClientTarget): CleanupOverview {
  const environmentId = runtimeTargetEnvironmentId(owner)
  const hostId = environmentId ? toRuntimeExecutionHostId(environmentId) : LOCAL_EXECUTION_HOST_ID
  const allGroups = useBotGroups()
  const groups = useMemo(
    () => allGroups.filter((group) => group.hostId === hostId),
    [allGroups, hostId]
  )
  const allRepos = useAppStore((state) => state.repos)
  const repos = useMemo(
    () => allRepos.filter((repo) => !isFolderRepo(repo) && getRepoExecutionHostId(repo) === hostId),
    [allRepos, hostId]
  )
  const [codeByGroup, setCodeByGroup] = useState<ReadonlyMap<string, CleanupGroup>>(new Map())
  const [readProjects, setReadProjects] = useState<ReadonlyMap<string, ReadProject>>(new Map())
  const [groupsRead, setGroupsRead] = useState(false)

  const refreshGroups = useCallback(async (): Promise<void> => {
    const read = await callRuntimeRpc<{ groups: CleanupGroup[] }>(
      owner,
      'squad.cleanup.groups',
      {},
      { timeoutMs: READ_TIMEOUT_MS }
    ).catch(() => null)
    if (read) {
      setCodeByGroup(new Map(read.groups.map((group) => [group.groupId, group])))
    }
    setGroupsRead(true)
  }, [owner])

  const refreshProject = useCallback(
    async (repoId: string): Promise<void> => {
      const read: ReadProject = await callRuntimeRpc<{ project: CleanupProject }>(
        owner,
        'squad.cleanup.project',
        { repoId },
        { timeoutMs: READ_TIMEOUT_MS }
      ).then(
        ({ project }) => project,
        (error: unknown) =>
          hasRuntimeRpcErrorCode(error, 'method_not_found') ? 'unsupported' : 'failed'
      )
      setReadProjects((previous) => new Map(previous).set(repoId, read))
    },
    [owner]
  )

  // Groups come, go and are archived elsewhere too; a list re-read alone changes none of these.
  const groupsKey = groups.map(({ id, archivedAt }) => `${id}:${archivedAt ?? ''}`).join('|')
  useEffect(() => {
    void refreshGroups()
  }, [groupsKey, refreshGroups])

  const repoIds = repos.map(({ id }) => id).join('|')
  useEffect(() => {
    void mapWithConcurrency(repoIds.split('|').filter(Boolean), PROJECTS_AT_ONCE, refreshProject)
  }, [repoIds, refreshProject])

  return {
    hostId,
    groups,
    codeByGroup,
    projects: repos.flatMap((repo) => {
      const project = readProjects.get(repo.id)
      return project && typeof project !== 'string' ? [{ repo, project }] : []
    }),
    unread: repos.filter(({ id }) => readProjects.get(id) === 'failed'),
    reading: !groupsRead || repos.some(({ id }) => !readProjects.has(id)),
    refreshGroups,
    refreshProject
  }
}
