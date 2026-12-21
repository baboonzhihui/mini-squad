import { mkdtemp, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { removeTempDirs } from '../../../../shared/testing/remove-temp-dirs.test-support'
import type { WorktreeMeta } from '../../../../shared/worktree/meta-types'
import { gitExecFileAsync } from '../../../git/command-runner/git-exec-file'
import { partialRuntimeStore } from '../../construction/test-context/runtime-store-partial-fixture'
import { OrcaRuntimeService } from '../../orca-runtime'

function meta(instanceId: string): WorktreeMeta {
  return {
    instanceId,
    hostId: 'local',
    displayName: instanceId,
    comment: '',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 0
  }
}

it('reports the real branch and workspace name from a cold worktree cache', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'orca-reference-cold-')))
  onTestFinished(() => removeTempDirs([root]))
  const main = join(root, 'repo')
  const linked = join(root, 'b2')
  const git = (...argv: string[]) => gitExecFileAsync(argv, { cwd: root })
  await git('init', '--quiet', main)
  await git(
    '-C',
    main,
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@example.com',
    '-c',
    `core.hooksPath=${join(root, 'no-hooks')}`,
    'commit',
    '--quiet',
    '--allow-empty',
    '-m',
    'base'
  )
  await git('-C', main, 'worktree', 'add', '--quiet', '-b', 'topic-two', linked)
  const repo = {
    id: 'repo',
    path: main,
    displayName: 'repo',
    badgeColor: 'blue',
    addedAt: 1,
    kind: 'git' as const
  }
  const url = 'https://github.com/acme/web/pull/44'
  const listedPath = (path: string) => path.replaceAll('\\', '/')
  const rows: Record<string, WorktreeMeta> = {
    [`repo::${listedPath(main)}`]: meta('root'),
    [`repo::${listedPath(linked)}`]: {
      ...meta('b2'),
      displayName: '',
      linkedItems: [{ provider: 'github', type: 'pr', number: 44, url }]
    }
  }
  const coldRuntime = () =>
    new OrcaRuntimeService(
      partialRuntimeStore({
        getRepos: () => [repo],
        getRepo: (id) => (id === repo.id ? repo : undefined),
        getAllWorktreeMeta: () => rows,
        getWorktreeMeta: (id) => rows[id]
      })
    )
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The fixture supplies only the empty record-store reads used by reference search.
  const emptyRecordStore = {
    getConversation: () => null,
    listConversations: () => [],
    getVisibleSessionTabIndex: () => ({ present: false, sessionIds: [] })
  } as unknown as Awaited<ReturnType<OrcaRuntimeService['openAgentSessionRecordStore']>>

  const { worktree } = await coldRuntime().listWorkspaceReferences(`path:${linked}`)
  const searching = coldRuntime()
  vi.spyOn(searching, 'openAgentSessionRecordStore').mockResolvedValue(emptyRecordStore)
  const found = await searching.findWorkspaceReferences({ query: url })

  expect(worktree).toMatchObject({ branch: 'refs/heads/topic-two', displayName: 'topic-two' })
  expect(found.matches.map((match) => match.workspace.name)).toEqual(['topic-two'])
})
