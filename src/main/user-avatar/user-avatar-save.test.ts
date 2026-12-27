import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { readUserAvatarFile } from './user-avatar-file'
import { removeUserAvatar, saveUserAvatar } from './user-avatar-save'

let root: string
let folder: string
let stored: string | null | undefined
const settings = {
  getSettings: () => ({ userAvatar: stored }),
  updateSettings: (updates: { userAvatar?: string | null }) => {
    stored = updates.userAvatar
  }
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'user-avatar-'))
  folder = join(root, 'user-avatar')
  stored = null
})
afterEach(() => rm(root, { recursive: true, force: true }))

/** A PNG header for `width` × `height`; `body` tells two pictures apart. */
function png(width: number, height: number, body = ''): string {
  const header = Buffer.alloc(33)
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(header)
  header.writeUInt32BE(13, 8)
  header.write('IHDR', 12, 'latin1')
  header.writeUInt32BE(width, 16)
  header.writeUInt32BE(height, 20)
  return Buffer.concat([header, deflateSync(Buffer.from(body))]).toString('base64')
}

/** Stands in for the native codec: new bytes, told apart by what they came from. */
const reencode = (bytes: Buffer): Buffer => Buffer.concat([Buffer.from('re'), bytes.subarray(33)])

it('stores its own copy, replaces it, and goes back to the default leaving no file', async () => {
  expect(await saveUserAvatar(settings, png(512, 512, 'first'), reencode, folder)).toEqual({
    ok: true
  })
  const first = stored
  expect(first).toMatch(/^[0-9a-f]{32}$/)
  const read = Buffer.from((await readUserAvatarFile(first, folder)) ?? '', 'base64')
  expect(read.subarray(0, 2).toString()).toBe('re')

  await saveUserAvatar(settings, png(512, 512, 'second'), reencode, folder)
  expect(stored).not.toBe(first)
  expect(await readdir(folder)).toEqual([`${stored}.png`])

  await removeUserAvatar(settings, folder)
  expect(stored).toBeNull()
  expect(await readdir(folder)).toEqual([])
})

it('refuses a bad picture before decoding it and keeps the one in use', async () => {
  await saveUserAvatar(settings, png(512, 512, 'kept'), reencode, folder)
  const kept = stored
  let decoded = 0
  const count = (bytes: Buffer): Buffer => {
    decoded += 1
    return bytes
  }
  const bad: unknown[] = [
    undefined,
    { png: png(512, 512) },
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64'),
    // Not square, and a header that claims far more pixels than it carries.
    png(512, 400),
    png(60_000, 60_000),
    'A'.repeat(4 * 1024 * 1024)
  ]
  for (const picture of bad) {
    expect(await saveUserAvatar(settings, picture, count, folder)).toEqual({
      ok: false,
      code: 'invalid'
    })
  }
  expect(decoded).toBe(0)
  expect(await saveUserAvatar(settings, png(512, 512), () => null, folder)).toEqual({
    ok: false,
    code: 'invalid'
  })
  expect(stored).toBe(kept)
  expect(await readUserAvatarFile(kept, folder)).not.toBeNull()
})

it('keeps the picture in use when a new one cannot be written', async () => {
  await writeFile(folder, 'a file where the folder goes')
  stored = 'a'.repeat(32)
  expect(await saveUserAvatar(settings, png(512, 512), reencode, folder)).toEqual({
    ok: false,
    code: 'saveFailed'
  })
  expect(stored).toBe('a'.repeat(32))
})

it('never reads or deletes outside its folder, whatever the settings file says', async () => {
  await saveUserAvatar(settings, png(512, 512, 'mine'), reencode, folder)
  const mine = stored
  const outside = join(root, 'secret.png')
  await writeFile(outside, 'secret')
  for (const version of ['../secret', '..\\secret', outside.replace(/\.png$/, '')]) {
    expect(await readUserAvatarFile(version, folder)).toBeNull()
    stored = version
    await removeUserAvatar(settings, folder)
  }
  expect(await readFile(outside, 'utf8')).toBe('secret')
  // Bytes changed on disk are not the saved picture, so they are never served as it.
  await writeFile(join(folder, `${mine}.png`), 'tampered')
  expect(await readUserAvatarFile(mine, folder)).toBeNull()
})
