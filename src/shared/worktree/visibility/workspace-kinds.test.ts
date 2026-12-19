import { describe, expect, it } from 'vitest'
import { isDefaultBranchWorkspace } from './workspace-kinds'

describe('isDefaultBranchWorkspace', () => {
  it('counts a detached-HEAD main checkout and folder root, but not blank offline git mains or folder instances', () => {
    const gitRepo = { kind: 'git' } as const
    const folderRepo = { kind: 'folder' } as const
    const head = '0123456789abcdef0123456789abcdef01234567'
    expect(isDefaultBranchWorkspace({ isMainWorktree: true, branch: '', head }, gitRepo)).toBe(true)
    expect(isDefaultBranchWorkspace({ isMainWorktree: true, branch: '', head: '' }, gitRepo)).toBe(
      false
    )
    expect(
      isDefaultBranchWorkspace({ isMainWorktree: true, branch: '', head: '' }, folderRepo)
    ).toBe(true)
    expect(
      isDefaultBranchWorkspace({ isMainWorktree: false, branch: '', head: '' }, folderRepo)
    ).toBe(false)
  })
})
