import { describe, expect, it } from 'vitest'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import type { BotGroup } from '../../../../../../shared/bots/bot-group'
import { makeTestBot } from '../../../../../../shared/bots/bot.test-fixture'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'
import { insertProjectBotGroupRows, projectBotGroupRowKey } from './project-bot-group-rows'

const repo: Repo = {
  id: 'r1',
  path: '/repos/mini-squad',
  displayName: 'mini-squad',
  badgeColor: '#6366f1',
  addedAt: 0
}

const bot = makeTestBot({ id: 'b1', hostId: 'local', projectId: 'p1', createdAt: 1 })
const home = makeFolderWorkspace({ id: 'home-g1' })
const group: BotGroup = {
  id: 'g1',
  name: '群组优化',
  hostId: 'local',
  revision: 1,
  projectId: 'p1',
  createdAt: 1,
  folder: 'g1',
  folderWorkspaceId: home.id,
  replyMode: { kind: 'mentions' },
  members: [{ botId: bot.id, sessionId: 'room-g1' }]
}

function makeRows(
  overrides: Partial<Extract<HostSectionRow, { type: 'header' }>> = {}
): HostSectionRow[] {
  return [
    {
      type: 'header',
      key: 'repo:r1',
      label: 'mini-squad',
      count: 1,
      icon: { kind: 'project' },
      repo,
      ...overrides
    },
    {
      type: 'pending-creation',
      key: 'pending:c1',
      creationId: 'c1',
      repo
    }
  ]
}

function rowKey(row: HostSectionRow): string {
  return row.type === 'item' ? row.rowKey : row.key
}

describe('insertProjectBotGroupRows', () => {
  const projectIdByRepoId = new Map([['r1', 'p1']])

  it('inserts bound bot groups directly below an expanded project header', () => {
    const result = insertProjectBotGroupRows(makeRows(), [group], [bot], [home], projectIdByRepoId)
    expect(result.map(rowKey)).toEqual(['repo:r1', projectBotGroupRowKey(group), 'pending:c1'])
  })

  it('omits bound bot groups when the project header is collapsed by key or collapseKey', () => {
    const byKey = insertProjectBotGroupRows(
      makeRows(),
      [group],
      [bot],
      [home],
      projectIdByRepoId,
      new Set(['repo:r1'])
    )
    expect(byKey.map(rowKey)).toEqual(['repo:r1', 'pending:c1'])

    const byCollapseKey = insertProjectBotGroupRows(
      makeRows({ collapseKey: 'repo:r1:host:local' }),
      [group],
      [bot],
      [home],
      projectIdByRepoId,
      new Set(['repo:r1:host:local'])
    )
    expect(byCollapseKey.map(rowKey)).toEqual(['repo:r1', 'pending:c1'])
  })

  it('propagates nested projectGroupDepth onto inserted bot group rows', () => {
    const result = insertProjectBotGroupRows(
      makeRows({ projectGroupDepth: 1 }),
      [group],
      [bot],
      [home],
      projectIdByRepoId
    )
    const botRow = result[1]
    expect(botRow.type).toBe('project-bot-group')
    if (botRow.type === 'project-bot-group') {
      expect(botRow.groupDepth).toBe(1)
    }
  })

  it('does not leak a collapsed project group onto a repeated header copy', () => {
    const rows: HostSectionRow[] = [
      {
        type: 'header',
        key: 'repo:r1',
        label: 'mini-squad',
        count: 1,
        icon: { kind: 'project' },
        repo
      },
      {
        type: 'header',
        key: 'repo:r1',
        collapseKey: 'repo:r1:copy',
        label: 'mini-squad',
        count: 1,
        icon: { kind: 'project' },
        repo,
        repeated: true
      }
    ]
    const result = insertProjectBotGroupRows(
      rows,
      [group],
      [bot],
      [home],
      projectIdByRepoId,
      new Set(['repo:r1'])
    )
    expect(result.map((row) => row.type)).toEqual(['header', 'header'])
  })
})
