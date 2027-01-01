import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { closeGroupHiddenWindows } from './bot-group-hidden-windows'

const token = 'a-realistic-test-registration-token'

async function windowServer(authenticate: boolean, hangs = false) {
  const commands: string[] = []
  const server = createServer((request, response) => {
    request.setEncoding('utf8')
    let body = ''
    request.on('data', (part: string) => {
      body += part
    })
    request.on('end', () => {
      const { kind: command }: { kind: string } = JSON.parse(body)
      commands.push(command)
      if (hangs) {
        return
      }
      if (authenticate && request.headers.authorization === `Bearer ${token}`) {
        response.setHeader('X-Orca-Window-Token', token)
      }
      response.end(command === 'ping' ? 'pong' : 'stopped')
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('Expected a loopback socket')
  }
  return { port: address.port, commands, close: () => server.close() }
}

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim()
}

it('sends stop only to the checked-out worktree’s authenticated hidden test window', async () => {
  const root = await mkdtemp(join(tmpdir(), 'orca-hidden-window-test-'))
  const [own, sibling, unrelated, hanging] = await Promise.all([
    windowServer(true),
    windowServer(true),
    windowServer(false),
    windowServer(true, true)
  ])
  try {
    git(root, 'init', '-q', '-b', 'main')
    git(
      root,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      'commit',
      '-qm',
      'init',
      '--allow-empty'
    )
    const first = join(root, 'first')
    const second = join(root, 'second')
    git(root, 'worktree', 'add', '-qb', 'first', first)
    git(root, 'worktree', 'add', '-qb', 'second', second)
    const registry = async (worktree: string) => {
      const directory = join(git(worktree, 'rev-parse', '--absolute-git-dir'), 'squad-windows')
      await mkdir(directory)
      return directory
    }
    const ownRecords = await registry(first)
    const siblingRecords = await registry(second)
    await Promise.all([
      writeFile(join(ownRecords, 'app.json'), JSON.stringify({ port: own.port, token })),
      writeFile(join(ownRecords, 'stale.json'), JSON.stringify({ port: unrelated.port, token })),
      writeFile(join(ownRecords, 'broken.json'), '{ port: broken'),
      writeFile(join(ownRecords, 'waiting.json'), JSON.stringify({ port: hanging.port, token })),
      writeFile(join(siblingRecords, 'app.json'), JSON.stringify({ port: sibling.port, token }))
    ])
    await closeGroupHiddenWindows(first)
    expect(own.commands).toEqual(['ping', 'stop'])
    expect(unrelated.commands).toEqual(['ping'])
    expect(sibling.commands).toEqual([])
    expect(hanging.commands).toEqual(['ping'])
    expect(await readdir(ownRecords)).toEqual(['waiting.json'])
    expect(await readdir(siblingRecords)).toEqual(['app.json'])
  } finally {
    own.close()
    sibling.close()
    unrelated.close()
    hanging.close()
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  }
})
