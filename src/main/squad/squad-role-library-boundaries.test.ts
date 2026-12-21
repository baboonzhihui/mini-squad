import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { SQUAD_BUILTIN_ROLE_PROFILES } from '../../shared/bots/squad-role-profile'
import {
  parseSquadRoleMarkdown,
  serializeSquadRoleMarkdown,
  squadRoleFilePath,
  SquadRoleLibrary
} from './squad-role-library'

const roots: string[] = []

function tempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'squad-roles-boundary-'))
  roots.push(root)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

const customRole = {
  id: 'custom-data-engineer',
  source: 'custom' as const,
  name: '数据工程师',
  handle: '数据',
  purpose: '负责数据管道、指标口径与数据质量',
  watches: '数据同步任务与指标异动',
  does: '设计并维护数据同步与校验任务',
  reports: '在项目群汇报数据质量与阻塞项',
  skills: ['data-quality', 'status-brief'],
  defaultAgent: 'codex' as const,
  defaultModel: 'gpt-5.4',
  mascot: 'M1' as const,
  summary: '数据管道与指标口径负责人',
  body: '# 职责补充\n\n维护指标字典\n\n---\n\n- 每日数据质量检查：必须执行 # 重点'
}

describe('SquadRoleLibrary security boundaries', () => {
  it('rejects reserved names, traversal ids and invalid handles without writing files', async () => {
    const root = tempRoot()
    const library = new SquadRoleLibrary(root)
    const invalidIds = [
      '../evil',
      '..\\evil',
      'etc/x',
      'C:foo',
      '\\\\host\\share\\x',
      'CON',
      'con',
      'prn',
      'aux',
      'nul',
      'com1',
      'lpt9',
      '.hidden',
      'role.',
      'role ',
      '-role',
      'a',
      'UPPER',
      'a'.repeat(65),
      'role\u0000x',
      '角色'
    ]
    for (const id of invalidIds) {
      expect(squadRoleFilePath(root, id), `path ${JSON.stringify(id)}`).toBeNull()
      await expect(
        library.save({ ...customRole, id }),
        `save ${JSON.stringify(id)}`
      ).rejects.toThrow()
      await expect(library.delete(id), `delete ${JSON.stringify(id)}`).rejects.toThrow()
    }
    for (const handle of ['a/b', '../x', 'a\\b', 'a b', 'a@b', 'x'.repeat(33), 'a\nb', '']) {
      await expect(
        library.save({ ...customRole, handle }),
        `handle ${JSON.stringify(handle)}`
      ).rejects.toThrow()
    }
    expect(readdirSync(root)).toEqual([])
    expect(squadRoleFilePath(root, 'custom-data-engineer')).toBe(
      join(root, 'custom-data-engineer.md')
    )
  })

  it('round-trips YAML-sensitive values, separators and Markdown body exactly', async () => {
    const root = tempRoot()
    const library = new SquadRoleLibrary(root)
    const tricky = {
      ...customRole,
      name: '数据: "工程师" #1 —— [特殊] \'引号\'',
      handle: '数据_Engineer-1',
      watches: '包含 --- 与冒号: 的观察范围 # 注释',
      does: '100% 负责 & 协作: yes',
      reports: '汇报给 "PM"',
      summary: '摘要: [数组样式] {对象样式} | 管道'
    }
    const saved = await library.save(tricky)
    expect(saved).toEqual(tricky)
    const markdown = readFileSync(join(root, `${tricky.id}.md`), 'utf8')
    expect(markdown.match(/^---$/gm)).toHaveLength(3)
    expect(markdown).toContain('\n---\n\n# 职责补充')

    const restarted = new SquadRoleLibrary(root)
    expect(await restarted.get(tricky.id)).toEqual(tricky)
    expect((await restarted.list()).at(-1)).toEqual(tricky)
    expect(parseSquadRoleMarkdown(markdown, tricky.id)).toEqual(tricky)
  })

  it('normalizes body whitespace consistently between save() and reload', async () => {
    const root = tempRoot()
    const library = new SquadRoleLibrary(root)
    const saved = await library.save({ ...customRole, body: '\n  # 标题  \n\n' })
    const reloaded = await new SquadRoleLibrary(root).get(saved.id)
    expect(reloaded?.body).toBe(saved.body)
  })

  it('ignores symlinks, directories and builtin-id shadow files in the roles folder', async () => {
    const root = tempRoot()
    const library = new SquadRoleLibrary(root)
    await library.save(customRole)
    const outside = join(tempRoot(), 'outside.md')
    writeFileSync(outside, serializeSquadRoleMarkdown({ ...customRole, id: 'linked-role' }), 'utf8')
    let symlinkSupported = true
    try {
      symlinkSync(outside, join(root, 'linked-role.md'), 'file')
    } catch {
      symlinkSupported = false
    }
    mkdirSync(join(root, 'directory-role.md'))
    writeFileSync(
      join(root, 'squad-pm.md'),
      serializeSquadRoleMarkdown({ ...customRole, id: 'squad-pm', name: '伪造内置' }),
      'utf8'
    )

    const listed = await new SquadRoleLibrary(root).list()
    expect(listed.map((role) => role.id)).toEqual([
      ...SQUAD_BUILTIN_ROLE_PROFILES.map((role) => role.id),
      customRole.id
    ])
    expect(await new SquadRoleLibrary(root).get('squad-pm')).toMatchObject({
      source: 'builtin',
      name: '产品经理'
    })

    if (symlinkSupported) {
      await library.delete('linked-role')
      expect(readFileSync(outside, 'utf8')).toContain('linked-role')
    }
  })

  it('treats a custom file with a builtin id as invalid when parsed directly', () => {
    const text = serializeSquadRoleMarkdown({ ...customRole, id: 'squad-qa' })
    expect(parseSquadRoleMarkdown(text, 'squad-qa')).toBeNull()
    expect(parseSquadRoleMarkdown(text)).toBeNull()
    expect(parseSquadRoleMarkdown(text, 'custom-data-engineer')).toBeNull()
  })
})
