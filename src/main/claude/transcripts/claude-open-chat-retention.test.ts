import { mkdir, mkdtemp, readFile, rm, stat, symlink, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { agentSessionRecordFixture } from '../../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { claudeProviderHandle } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle-encoding'
import { managedFilesAllowRetention } from '../configuration/claude-retention-settings'
import { keepOpenClaudeConversations } from './claude-open-chat-retention'

const DAY = 86_400_000
const now = Date.UTC(2030, 5, 1)

async function fixture() {
  const home = await mkdtemp(join(tmpdir(), 'squad-retention-'))
  const folder = join(home, 'projects', 'room')
  const shared = join(home, 'other-account')
  const policy = join(home, 'managed-settings.json')
  const path = (id: string) => join(folder, `${id}.jsonl`)
  await mkdir(folder, { recursive: true })
  await mkdir(shared)
  await symlink(join(home, 'projects'), join(shared, 'projects'), 'junction')
  const store = {
    listVisibleSessionIds: () => ['tab', 'recent'],
    listBackgroundSessionIds: () => ['bot', 'member'],
    getRecord(id: string) {
      const base = agentSessionRecordFixture()
      return {
        ...base,
        sessionId: id,
        accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: home },
        providerHandleChain: [
          { ...base.providerHandleChain[0]!, handle: claudeProviderHandle(id, null) }
        ]
      }
    }
  }
  return {
    home,
    shared,
    policy,
    path,
    async create(id: string, age: number) {
      await writeFile(path(id), '{"text":"原话"}\n')
      const date = new Date(now - age * DAY)
      await utimes(path(id), date, date)
    },
    age: async (id: string) => (now - (await stat(path(id))).mtimeMs) / DAY,
    run: () =>
      keepOpenClaudeConversations(store, now, async () => ({
        allowed: await managedFilesAllowRetention(policy),
        homes: [shared]
      }))
  }
}

it('keeps only open transcripts within 30 days without changing content or recent order', async ({
  onTestFinished
}) => {
  const f = await fixture()
  onTestFinished(() => rm(f.home, { recursive: true, force: true }))
  await f.create('tab', 32)
  await f.create('bot', 25)
  await f.create('member', 21)
  await f.create('recent', 18)
  await f.create('closed', 35)
  await f.run()
  expect(await f.age('closed')).toBe(35)
  expect(await f.age('recent')).toBe(18)
  expect(await f.age('member')).toBeGreaterThan(18)
  expect(await f.age('bot')).toBeGreaterThan(await f.age('member'))
  expect(await f.age('tab')).toBeGreaterThan(await f.age('bot'))
  expect(await f.age('tab')).toBeLessThan(30)
  expect(await readFile(f.path('bot'), 'utf8')).toBe('{"text":"原话"}\n')
})

it('leaves dates alone for explicit or unreadable settings, including shared accounts and policy', async ({
  onTestFinished
}) => {
  const f = await fixture()
  onTestFinished(() => rm(f.home, { recursive: true, force: true }))
  await f.create('bot', 35)
  const dropIns = join(f.home, 'managed-settings.d')
  await mkdir(dropIns)
  for (const [file, value] of [
    [join(f.home, 'settings.json'), '{"cleanupPeriodDays":30}'],
    [join(f.shared, 'remote-settings.json'), '{"settings":{"cleanupPeriodDays":1}}'],
    [join(f.home, 'settings.local.json'), '{'],
    [f.policy, '{"policyHelper":"unknown"}'],
    [join(dropIns, 'policy.json'), '{"cleanupPeriodDays":90}']
  ] as const) {
    await writeFile(file, value)
    await f.run()
    expect(await f.age('bot')).toBe(35)
    await rm(file)
  }
})
