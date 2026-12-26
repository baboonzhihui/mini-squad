import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import type { SquadBotDefinition } from '../../shared/bots/squad-bot-definition'
import { readSquadRoleTemplates } from './squad-role-library'
import { convertSquadRoles } from './squad-roles-to-bots'

let root = ''
let roles = ''

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'squad-roles-'))
  roles = join(root, 'mini-squad', 'ROLES')
  await mkdir(roles, { recursive: true })
  installFakeAppEnvironment({ getPath: () => root })
})
afterEach(() => rm(root, { recursive: true, force: true }))

/** A role file as earlier releases wrote it. */
const roleFile = (id: string, source: string, name: string, agent = 'codex') =>
  `---\nid: ${id}\nsource: ${source}\nname: ${name}\nhandle: ${name}\npurpose: 负责${name}\nskills:\n  - status-brief\ndefaultAgent: ${agent}\n---\n\n我自己写的补充\n`

type FakeBot = { name: string; templateId?: string; handle?: string }

function host(bots: FakeBot[], failOn?: string) {
  let saved: string | null = null
  let failing = failOn
  const made: { bot: SquadBotDefinition; notes?: string }[] = []
  return {
    bots,
    made,
    recover: () => (failing = undefined),
    run: () =>
      convertSquadRoles({
        bots: () => bots,
        templates: () => readSquadRoleTemplates(roles),
        engines: async () => ['opencode', 'codex'],
        create: async (bot, from) => {
          if (bot.name === failing) {
            throw new Error('disk full')
          }
          made.push({ bot, ...(from.notes ? { notes: from.notes } : {}) })
          bots.push({ name: bot.name, handle: bot.handle })
        },
        read: async () => saved,
        write: async (text) => {
          saved = text
        },
        now: () => 1000
      })
  }
}

describe('turning role templates into bots', () => {
  it('makes one bot for every role no bot plays, and says which edits a bot already covered', async () => {
    await writeFile(
      join(roles, 'project-manager.md'),
      roleFile('project-manager', 'custom', '项目经理')
    )
    await writeFile(
      join(roles, 'override__squad-pm.md'),
      roleFile('squad-pm', 'builtin', '产品经理')
    )
    const { made, run } = host([
      { name: '产品经理', templateId: 'squad-pm' },
      { name: '前端' },
      { name: '测试' }
    ])
    expect(await run()).toEqual({
      at: 1000,
      created: ['项目经理', '技术经理', '后端工程师'],
      kept: ['产品经理']
    })
    // The owner's own 项目经理 wins over the built-in one, its notes kept.
    expect(made[0]).toMatchObject({ bot: { purpose: '负责项目经理' }, notes: '我自己写的补充' })
  })

  it('never brings back a bot deleted after the conversion', async () => {
    const { bots, made, run } = host([{ name: '安全审计' }])
    await run()
    expect(made).toHaveLength(6)
    bots.splice(1)
    await run()
    expect(made).toHaveLength(6)
  })

  it('picks up where a failed run stopped', async () => {
    const { made, run, recover } = host([{ name: '安全审计' }], '技术经理')
    await expect(run()).rejects.toThrow('disk full')
    expect(made.map(({ bot }) => bot.name)).toEqual(['产品经理', '项目经理'])
    recover()
    expect((await run())?.created).toHaveLength(6)
    expect(made).toHaveLength(6)
  })

  it('leaves a new install empty', async () => {
    const { made, run } = host([])
    expect(await run()).toBeNull()
    expect(made).toEqual([])
  })

  it('uses an engine this computer has', async () => {
    const { made, run } = host([{ name: '安全审计' }])
    await run()
    expect(Object.fromEntries(made.map(({ bot }) => [bot.name, bot.agent]))).toMatchObject({
      产品经理: 'opencode',
      技术经理: 'codex'
    })
  })
})
