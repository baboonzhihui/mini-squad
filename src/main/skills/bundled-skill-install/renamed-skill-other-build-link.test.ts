import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { bundledSkillInstallAction } from '../../../shared/skills/bundled/bundled-skill-summary'
import { skillInstallJournalPath } from '../install/skill-install-recovery'
import { skillInstallReceiptPath } from '../transaction-state/skill-install-provenance'
import { bundledSkillTextDigest } from './bundled-skill-classification'
import { nativeBundledSkillFilesystem } from './bundled-skill-filesystem'
import {
  autoUpdateInstalledBundledSkills,
  previewBundledSkillInstall
} from './bundled-skill-installation'
import type { BundledSkillSource } from './bundled-skill-sources'
import { recordBundledSkillDigestWritten } from './bundled-skill-written-digests'
import {
  linkDirectory,
  makeSkillHome,
  NAME,
  NEW_SOURCE,
  removeSkillHomes,
  serviceInput,
  snapshot,
  writeCopy,
  type SkillHome
} from './testing/bundled-skill-home'

afterEach(removeSkillHomes)

const FORMER_NAME = 'former-test-skill'
const OTHER_BUILD_TEXT = `---\nname: ${NAME}\ndescription: Newer build\n---\n\nFrom another Orca build\n`
const OTHER_BUILD_FORMER_TEXT = `---\nname: ${FORMER_NAME}\ndescription: Old build\n---\n\nFrom pre-rename Orca build\n`
const THIRD_PARTY_TEXT = `---\nname: unrelated-skill\ndescription: Third party\n---\n\nNot Orca\n`
const RENAMED_SOURCE: BundledSkillSource = { ...NEW_SOURCE, aliases: [FORMER_NAME] }

async function recordDigest(home: SkillHome, skillName: string, text: string): Promise<void> {
  await recordBundledSkillDigestWritten(
    nativeBundledSkillFilesystem,
    home.home,
    skillName,
    bundledSkillTextDigest(Buffer.from(text, 'utf8'))
  )
}

async function writeMarkerFile(path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, '{}')
}

describe('former-name forwarding link to another Orca build copy', () => {
  it('skips a shared forwarding link pointing at an other-build canonical copy without modifying disk', async () => {
    const home = await makeSkillHome()
    const sharedFormer = join(dirname(home.shared), FORMER_NAME)
    await writeCopy(home.shared, OTHER_BUILD_TEXT)
    await recordDigest(home, NAME, OTHER_BUILD_TEXT)
    await linkDirectory(home.shared, sharedFormer)
    const beforeShared = await snapshot(home.shared)
    const beforeFormer = await snapshot(sharedFormer)
    const input = {
      ...serviceInput(home, { agents: ['claude'], installedOnly: true }),
      sources: [RENAMED_SOURCE]
    }

    const plan = await previewBundledSkillInstall(input)
    expect(plan.skills[0].ops.map((op) => [op.path, op.kind, op.reason, op.replaceable])).toEqual([
      [home.shared, 'leave', 'other-build', false]
    ])
    expect(bundledSkillInstallAction(plan)).toEqual({ kind: 'none' })

    const forced = await previewBundledSkillInstall({ ...input, force: [sharedFormer] })
    expect(forced.skills[0].ops.map((op) => [op.path, op.kind, op.reason])).toEqual([
      [home.shared, 'leave', 'other-build']
    ])

    await autoUpdateInstalledBundledSkills({ ...input, names: [NAME] })
    expect(await snapshot(home.shared)).toBe(beforeShared)
    expect(await snapshot(sharedFormer)).toBe(beforeFormer)
  })

  it('leaves an agent former link to a shared other-build forwarding chain as non-replaceable other-build', async () => {
    const home = await makeSkillHome()
    const sharedFormer = join(dirname(home.shared), FORMER_NAME)
    const claudeFormer = join(dirname(home.claude), FORMER_NAME)
    await writeCopy(home.shared, OTHER_BUILD_TEXT)
    await recordDigest(home, NAME, OTHER_BUILD_TEXT)
    await linkDirectory(home.shared, sharedFormer)
    await mkdir(dirname(home.claude), { recursive: true })
    await linkDirectory(home.shared, home.claude)
    await linkDirectory(sharedFormer, claudeFormer)
    const beforeShared = await snapshot(home.shared)
    const beforeSharedFormer = await snapshot(sharedFormer)
    const beforeClaudeFormer = await snapshot(claudeFormer)
    const input = {
      ...serviceInput(home, { agents: ['claude'], installedOnly: true }),
      sources: [RENAMED_SOURCE]
    }

    const plan = await previewBundledSkillInstall(input)
    expect(
      plan.skills[0].ops.map((op) => [op.path, op.kind, op.reason, op.replaceable, op.cleanup])
    ).toEqual([
      [home.shared, 'leave', 'other-build', false, []],
      [home.claude, 'keep', undefined, undefined, []],
      [claudeFormer, 'leave', 'other-build', undefined, []]
    ])
    expect(bundledSkillInstallAction(plan)).toEqual({ kind: 'none' })

    await autoUpdateInstalledBundledSkills({ ...input, names: [NAME] })
    expect(await snapshot(home.shared)).toBe(beforeShared)
    expect(await snapshot(sharedFormer)).toBe(beforeSharedFormer)
    expect(await snapshot(claudeFormer)).toBe(beforeClaudeFormer)
  })

  it('leaves an agent former link to a shared real other-build former folder as non-replaceable other-build', async () => {
    const home = await makeSkillHome()
    const sharedFormer = join(dirname(home.shared), FORMER_NAME)
    const claudeFormer = join(dirname(home.claude), FORMER_NAME)
    await writeCopy(sharedFormer, OTHER_BUILD_FORMER_TEXT)
    await recordDigest(home, FORMER_NAME, OTHER_BUILD_FORMER_TEXT)
    await mkdir(dirname(home.claude), { recursive: true })
    await linkDirectory(sharedFormer, claudeFormer)
    const input = {
      ...serviceInput(home, { agents: ['claude'], installedOnly: false }),
      sources: [RENAMED_SOURCE]
    }

    const plan = await previewBundledSkillInstall(input)
    const claudeFormerOp = plan.skills[0].ops.find((op) => op.path === claudeFormer)
    expect(claudeFormerOp).toMatchObject({
      path: claudeFormer,
      kind: 'leave',
      reason: 'other-build',
      cleanup: []
    })
    expect(claudeFormerOp?.replaceable).toBeUndefined()
  })

  it('leaves an agent former forwarding link to its own other-build canonical folder as non-replaceable other-build', async () => {
    const home = await makeSkillHome()
    const claudeFormer = join(dirname(home.claude), FORMER_NAME)
    await writeCopy(home.claude, OTHER_BUILD_TEXT)
    await recordDigest(home, NAME, OTHER_BUILD_TEXT)
    await linkDirectory(home.claude, claudeFormer)
    const input = {
      ...serviceInput(home, { agents: ['claude'], installedOnly: true }),
      sources: [RENAMED_SOURCE]
    }

    const plan = await previewBundledSkillInstall(input)
    expect(
      plan.skills[0].ops.map((op) => [op.path, op.kind, op.reason, op.replaceable, op.cleanup])
    ).toEqual([
      [home.claude, 'leave', 'other-build', false, []],
      [claudeFormer, 'leave', 'other-build', undefined, []]
    ])
    expect(bundledSkillInstallAction(plan)).toEqual({ kind: 'none' })
  })

  it('leaves an agent former forwarding link through its canonical link to shared other-build as other-build', async () => {
    const home = await makeSkillHome()
    const claudeFormer = join(dirname(home.claude), FORMER_NAME)
    await writeCopy(home.shared, OTHER_BUILD_TEXT)
    await recordDigest(home, NAME, OTHER_BUILD_TEXT)
    await mkdir(dirname(home.claude), { recursive: true })
    await linkDirectory(home.shared, home.claude)
    await linkDirectory(home.claude, claudeFormer)
    const input = {
      ...serviceInput(home, { agents: ['claude'], installedOnly: true }),
      sources: [RENAMED_SOURCE]
    }

    const plan = await previewBundledSkillInstall(input)
    expect(
      plan.skills[0].ops.map((op) => [op.path, op.kind, op.reason, op.replaceable, op.cleanup])
    ).toEqual([
      [home.shared, 'leave', 'other-build', false, []],
      [home.claude, 'keep', undefined, undefined, []],
      [claudeFormer, 'leave', 'other-build', undefined, []]
    ])
    expect(bundledSkillInstallAction(plan)).toEqual({ kind: 'none' })
  })

  it('keeps reporting other when canonical is a third-party skill', async () => {
    const home = await makeSkillHome()
    const sharedFormer = join(dirname(home.shared), FORMER_NAME)
    await writeCopy(home.shared, THIRD_PARTY_TEXT)
    await linkDirectory(home.shared, sharedFormer)
    const input = {
      ...serviceInput(home, { agents: [], installedOnly: false }),
      sources: [RENAMED_SOURCE]
    }

    const plan = await previewBundledSkillInstall(input)
    expect(plan.skills[0].ops.map((op) => [op.path, op.kind, op.reason])).toEqual([
      [home.shared, 'leave', 'other'],
      [sharedFormer, 'leave', 'other']
    ])
  })

  it('keeps reporting other when canonical is an edited copy without a recorded digest', async () => {
    const home = await makeSkillHome()
    const sharedFormer = join(dirname(home.shared), FORMER_NAME)
    await writeCopy(home.shared, OTHER_BUILD_TEXT)
    await linkDirectory(home.shared, sharedFormer)
    const input = {
      ...serviceInput(home, { agents: [], installedOnly: true }),
      sources: [RENAMED_SOURCE]
    }

    const plan = await previewBundledSkillInstall(input)
    expect(plan.skills[0].ops.map((op) => [op.path, op.kind, op.reason])).toEqual([
      [home.shared, 'leave', 'edited'],
      [sharedFormer, 'leave', 'other']
    ])
  })

  it('keeps reporting other when the former forwarding link has a cloud receipt', async () => {
    const home = await makeSkillHome()
    const sharedFormer = join(dirname(home.shared), FORMER_NAME)
    await writeCopy(home.shared, OTHER_BUILD_TEXT)
    await recordDigest(home, NAME, OTHER_BUILD_TEXT)
    await linkDirectory(home.shared, sharedFormer)
    await writeMarkerFile(skillInstallReceiptPath(home.state, sharedFormer))
    const input = {
      ...serviceInput(home, { agents: [], installedOnly: true }),
      sources: [RENAMED_SOURCE]
    }

    const plan = await previewBundledSkillInstall(input)
    expect(plan.skills[0].ops.map((op) => [op.path, op.kind, op.reason])).toEqual([
      [home.shared, 'leave', 'other-build'],
      [sharedFormer, 'leave', 'other']
    ])
  })

  it('keeps reporting other when the canonical other-build target has a cloud receipt', async () => {
    const home = await makeSkillHome()
    const sharedFormer = join(dirname(home.shared), FORMER_NAME)
    await writeCopy(home.shared, OTHER_BUILD_TEXT)
    await recordDigest(home, NAME, OTHER_BUILD_TEXT)
    await linkDirectory(home.shared, sharedFormer)
    await writeMarkerFile(skillInstallReceiptPath(home.state, home.shared))
    const input = {
      ...serviceInput(home, { agents: [], installedOnly: false }),
      sources: [RENAMED_SOURCE]
    }

    const plan = await previewBundledSkillInstall(input)
    expect(plan.skills[0].ops.map((op) => [op.path, op.kind, op.reason])).toEqual([
      [home.shared, 'leave', 'other'],
      [sharedFormer, 'leave', 'other']
    ])
  })

  it('keeps reporting busy when the former forwarding link has a pending cloud transaction', async () => {
    const home = await makeSkillHome()
    const sharedFormer = join(dirname(home.shared), FORMER_NAME)
    await writeCopy(home.shared, OTHER_BUILD_TEXT)
    await recordDigest(home, NAME, OTHER_BUILD_TEXT)
    await linkDirectory(home.shared, sharedFormer)
    await writeMarkerFile(skillInstallJournalPath(home.state, sharedFormer))
    const input = {
      ...serviceInput(home, { agents: [], installedOnly: true }),
      sources: [RENAMED_SOURCE]
    }

    const plan = await previewBundledSkillInstall(input)
    expect(plan.skills[0].ops.map((op) => [op.path, op.kind, op.reason])).toEqual([
      [home.shared, 'leave', 'other-build'],
      [sharedFormer, 'leave', 'busy']
    ])
  })

  it('keeps reporting other for a real third-party directory under the former name', async () => {
    const home = await makeSkillHome()
    const sharedFormer = join(dirname(home.shared), FORMER_NAME)
    await writeCopy(home.shared, OTHER_BUILD_TEXT)
    await recordDigest(home, NAME, OTHER_BUILD_TEXT)
    await writeCopy(sharedFormer, THIRD_PARTY_TEXT)
    const input = {
      ...serviceInput(home, { agents: [], installedOnly: true }),
      sources: [RENAMED_SOURCE]
    }

    const plan = await previewBundledSkillInstall(input)
    expect(plan.skills[0].ops.map((op) => [op.path, op.kind, op.reason])).toEqual([
      [home.shared, 'leave', 'other-build'],
      [sharedFormer, 'leave', 'other']
    ])
  })
})
