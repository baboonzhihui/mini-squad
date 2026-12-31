import { expect, it } from 'vitest'
import { squadManagerCompaction, squadManagerTurnKind } from './squad-manager-commands'

it('takes only a bare /compact message as a compaction', () => {
  expect(squadManagerCompaction('/compact', 0)).toBe('')
  expect(squadManagerCompaction(' /compact 保留各群进展', 0)).toBe('保留各群进展')
  expect(squadManagerCompaction('/compact', 1)).toBeNull()
  expect(squadManagerCompaction('怎么用 /compact', 0)).toBeNull()
  expect(squadManagerCompaction('/compacts', 0)).toBeNull()
})

it('lets only what the engine has lead a turn unquoted', () => {
  const reported = [
    { name: 'context', kind: 'command', builtin: true },
    { name: 'review-notes', kind: 'skill' }
  ] as const
  expect(squadManagerTurnKind('/context', reported)).toBe('command')
  expect(squadManagerTurnKind('/review-notes 看看进度', reported)).toBe('skill')
  expect(squadManagerTurnKind('/unknown 看看进度', reported)).toBe('words')
  expect(squadManagerTurnKind('/usr/bin 是什么', undefined)).toBe('words')
  expect(squadManagerTurnKind('/clear', undefined)).toBe('words')
  expect(squadManagerTurnKind('新建一个 Bot', reported)).toBe('words')
})
