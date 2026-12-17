// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { squadRoleProfilesFromBuiltins } from '../../../../shared/bots/squad-role-profile'
import type { SquadRoleProfile } from './squad-manager-contract'
import { SquadRoleLibraryPanel } from './SquadRoleLibraryPanel'

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() }
}))

const builtins = squadRoleProfilesFromBuiltins()
const customRole: SquadRoleProfile = {
  id: 'custom-data-analyst',
  source: 'custom',
  name: '数据分析师',
  handle: '数据分析',
  purpose: '分析业务指标并输出洞察',
  watches: '数据看板与指标异常',
  does: '编写分析脚本，核对口径',
  reports: '向产品经理汇报分析结论',
  skills: ['status-brief'],
  defaultAgent: 'codex'
}

function renderPanel(overrides?: {
  onSaveRole?: (role: SquadRoleProfile) => Promise<void>
  onDeleteRole?: (id: string) => Promise<void>
  onUseRole?: (role: SquadRoleProfile) => void
}) {
  const onSaveRole = overrides?.onSaveRole ?? vi.fn(async () => undefined)
  const onDeleteRole = overrides?.onDeleteRole ?? vi.fn(async () => undefined)
  render(
    <SquadRoleLibraryPanel
      roles={[...builtins, customRole]}
      loading={false}
      error={null}
      onRetry={vi.fn()}
      onSaveRole={onSaveRole}
      onDeleteRole={onDeleteRole}
      onUseRole={overrides?.onUseRole}
    />
  )
  return { onSaveRole, onDeleteRole }
}

afterEach(() => {
  cleanup()
})

describe('SquadRoleLibraryPanel', () => {
  it('lists builtin and custom roles with source badges, engine and global-storage copy', () => {
    renderPanel()
    expect(screen.getByText('全局角色模板库')).toBeTruthy()
    expect(screen.getByText(/内置模板 \+ 自定义角色/)).toBeTruthy()
    expect(screen.getByText(/产品经理/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /数据分析师/ })).toBeTruthy()
    expect(screen.getAllByText('内置').length).toBeGreaterThan(0)
    expect(screen.getByText('自定义')).toBeTruthy()
    expect(screen.getAllByText(/默认引擎：Claude Code/).length).toBeGreaterThan(0)
  })

  it('copies a builtin template into a new custom role through the editor', async () => {
    const { onSaveRole } = renderPanel()
    fireEvent.click(screen.getByRole('button', { name: /复制为自定义/ }))
    expect(screen.getByText('复制内置角色模板')).toBeTruthy()
    const nameInput = screen.getByLabelText('角色名称') as HTMLInputElement
    expect(nameInput.value).toContain('副本')
    fireEvent.change(nameInput, { target: { value: '我的 PM' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '保存到角色库' }))
    })
    await waitFor(() => expect(onSaveRole).toHaveBeenCalledTimes(1))
    const saved = (onSaveRole as ReturnType<typeof vi.fn>).mock.calls[0]![0] as SquadRoleProfile
    expect(saved.source).toBe('custom')
    expect(saved.id).toMatch(/^custom-/)
    expect(saved.name).toBe('我的 PM')
    expect(saved.handle.length).toBeLessThanOrEqual(32)
    expect(screen.queryByText('复制内置角色模板')).toBeNull()
  })

  it('creates a new custom role and rejects invalid skills inline', async () => {
    const { onSaveRole } = renderPanel()
    fireEvent.click(screen.getByRole('button', { name: /新建/ }))
    expect(screen.getByText('新建自定义角色')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('角色名称'), { target: { value: '数据科学家' } })
    fireEvent.change(screen.getByLabelText(/Handle/), { target: { value: '数据科学' } })
    fireEvent.change(screen.getByLabelText('角色定位 purpose'), { target: { value: '分析数据' } })
    fireEvent.change(screen.getByLabelText('技能 skills'), { target: { value: 'Bad Skill' } })
    fireEvent.click(screen.getByRole('button', { name: '保存到角色库' }))
    expect(screen.getByRole('alert').textContent).toContain('技能名只能使用')
    expect(onSaveRole).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('技能 skills'), {
      target: { value: 'status-brief, incident-timeline' }
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '保存到角色库' }))
    })
    await waitFor(() => expect(onSaveRole).toHaveBeenCalledTimes(1))
    const saved = (onSaveRole as ReturnType<typeof vi.fn>).mock.calls[0]![0] as SquadRoleProfile
    expect(saved).toMatchObject({
      source: 'custom',
      name: '数据科学家',
      handle: '数据科学',
      purpose: '分析数据',
      skills: ['status-brief', 'incident-timeline'],
      defaultAgent: 'claude'
    })
    expect(saved.id).toMatch(/^custom-[a-z0-9-]+$/)
  })

  it('edits and deletes a custom role while keeping builtin roles read-only', async () => {
    const { onSaveRole, onDeleteRole } = renderPanel()
    fireEvent.click(screen.getByRole('button', { name: /数据分析师/ }))
    expect(screen.getByText('自定义')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '编辑' }))
    const nameInput = screen.getByLabelText('角色名称') as HTMLInputElement
    expect(nameInput.value).toBe('数据分析师')
    fireEvent.change(nameInput, { target: { value: '数据分析专家' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '保存修改' }))
    })
    await waitFor(() => expect(onSaveRole).toHaveBeenCalledTimes(1))
    const saved = (onSaveRole as ReturnType<typeof vi.fn>).mock.calls[0]![0] as SquadRoleProfile
    expect(saved.id).toBe(customRole.id)
    expect(saved.name).toBe('数据分析专家')

    if (screen.queryByRole('button', { name: '删除' }) === null) {
      fireEvent.click(screen.getByRole('button', { name: /数据分析师/ }))
    }
    fireEvent.click(screen.getByRole('button', { name: '删除' }))
    expect(screen.getByText(/确认删除自定义角色/)).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '删除' }))
    })
    await waitFor(() => expect(onDeleteRole).toHaveBeenCalledWith(customRole.id))
  })

  it('shows load errors with a retry action', () => {
    const onRetry = vi.fn()
    render(
      <SquadRoleLibraryPanel
        roles={[]}
        loading={false}
        error="读取失败"
        onRetry={onRetry}
        onSaveRole={vi.fn(async () => undefined)}
        onDeleteRole={vi.fn(async () => undefined)}
      />
    )
    expect(screen.getByText(/角色库加载失败：读取失败/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /重试/ }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
