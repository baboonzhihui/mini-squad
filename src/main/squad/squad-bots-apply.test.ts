import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { localBotHomeFilesystem } from '../bots/bot-home'
import { replaceSquadBotSoul } from './squad-bots-apply'

let home = ''
beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'squad-soul-'))
})
afterEach(() => rm(home, { recursive: true, force: true }))

describe('replacing a SOUL.md from the card', () => {
  it('writes only over the text the owner saw', async () => {
    const path = join(home, 'SOUL.md')
    await writeFile(path, '# 后端\n\n旧职责\n')
    await replaceSquadBotSoul(
      localBotHomeFilesystem,
      home,
      '# 后端\n\n旧职责\n',
      '# 后端\n\n新职责'
    )
    expect(await readFile(path, 'utf8')).toBe('# 后端\n\n新职责\n')

    await writeFile(path, '# 后端\n\n刚手改过\n')
    await expect(
      replaceSquadBotSoul(localBotHomeFilesystem, home, '# 后端\n\n新职责\n', '# 后端\n\n覆盖')
    ).rejects.toThrow('刚被改过')
    expect(await readFile(path, 'utf8')).toBe('# 后端\n\n刚手改过\n')
  })
})
