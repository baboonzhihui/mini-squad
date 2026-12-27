import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { AgentSessionAttachmentStore } from '../native-chat/agent-session-attachments/agent-session-attachment-store'
import { keepSquadManagerImages } from './squad-manager-attachments'

let root = ''
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'squad-images-'))
})
afterEach(() => rm(root, { recursive: true, force: true }))

it('copies files only for this computer’s own window; anyone else may name stored ones alone', async () => {
  const store = new AgentSessionAttachmentStore(join(root, 'store'), { hasSession: () => true })
  const mine = join(root, 'mock.png')
  await writeFile(mine, 'pixels')

  await expect(keepSquadManagerImages(store, [mine], false)).rejects.toThrow(
    '读不到 图片，请重新附加'
  )

  const [kept] = await keepSquadManagerImages(store, [mine], true)
  expect(kept?.name).toBe('mock.png')
  expect(kept?.path.startsWith(store.rootDir)).toBe(true)
  // A retry names the stored copy, so it outlives the original.
  await rm(mine)
  const [again] = await keepSquadManagerImages(store, [kept!.path], true)
  expect(again).toEqual(kept)
  expect(await readFile(again!.path, 'utf8')).toBe('pixels')
})
