import { join, resolve } from 'node:path'
import type { BundledSkillOp } from '../../../shared/skills/bundled/bundled-skill-plan'
import type { BundledSkillSource } from './bundled-skill-sources'
import {
  hasCloudReceipt,
  hasPendingCloudTransaction,
  stateKeysFor
} from './bundled-skill-cloud-state'
import { classifyBundledSkillPath } from './bundled-skill-classification'
import type { BundledSkillPlanInput } from './bundled-skill-plan'
import { recoverySiblings } from './bundled-skill-swap-recovery'
import { isOtherBuildCopy } from './bundled-skill-written-digests'
import { bundledSkillPathKey, type BundledSkillTargetRoot } from './bundled-skill-targets'

export async function planFormerSkillPlacements(
  input: BundledSkillPlanInput,
  root: BundledSkillTargetRoot,
  source: BundledSkillSource,
  digest: string,
  sharedRoot: BundledSkillTargetRoot | undefined
): Promise<{
  installed: boolean
  previous: NonNullable<BundledSkillOp['previous']>
  leaves: BundledSkillOp[]
  orcaTextBesideFiles: Set<string>
}> {
  const orcaTextBesideFiles = new Set<string>()
  const previous: NonNullable<BundledSkillOp['previous']>[number][] = []
  const leaves: BundledSkillOp[] = []
  let installed = false
  const { filesystem, stateDirectory } = input
  const targetState = async (
    path: string,
    digestName: (realPath: string) => string | null
  ): Promise<'released' | 'other-build' | 'other'> => {
    const realPath = await filesystem.realpath(path)
    if (!realPath || (await hasCloudReceipt(stateDirectory, stateKeysFor(path, realPath)))) {
      return 'other'
    }
    const target = await classifyBundledSkillPath(filesystem, realPath, source, digest)
    if (target.folderClass === 'current' || target.folderClass === 'released') {
      return 'released'
    }
    const name = target.folderClass === 'edited' ? digestName(realPath) : null
    if (
      name !== null &&
      (await isOtherBuildCopy(
        filesystem,
        input.destination,
        { name, releasedDigests: source.releasedDigests },
        target.observed
      ))
    ) {
      return 'other-build'
    }
    return 'other'
  }
  const sharedCanonicalKey = sharedRoot
    ? bundledSkillPathKey(join(sharedRoot.realPath, source.name))
    : null
  for (const name of source.aliases ?? []) {
    const path = join(root.path, name)
    const keys = stateKeysFor(path, join(root.realPath, name))
    const classified = await classifyBundledSkillPath(filesystem, path, source, digest)
    const { observed } = classified
    if (observed.kind === 'absent') {
      continue
    }
    let owned = classified.folderClass === 'released' || classified.folderClass === 'current'
    let otherBuildLink = false
    const linkedRealPath = observed.kind === 'link' ? await filesystem.realpath(path) : null
    const canonical = bundledSkillPathKey(join(root.realPath, source.name))
    // Junctions store an absolute spelling (linked home, subst drive), so also compare realpaths.
    const forwarding =
      observed.kind === 'link' &&
      (bundledSkillPathKey(resolve(root.realPath, observed.target)) === canonical ||
        (linkedRealPath !== null && bundledSkillPathKey(linkedRealPath) === canonical))
    if (observed.kind === 'link' && sharedRoot && !forwarding) {
      const target = linkedRealPath ?? resolve(root.realPath, observed.target)
      const formerShared = join(sharedRoot.realPath, name)
      const sharedTarget = (await filesystem.realpath(join(sharedRoot.path, name))) ?? formerShared
      if (bundledSkillPathKey(target) === bundledSkillPathKey(sharedTarget)) {
        const state = await targetState(join(sharedRoot.path, name), (realPath) => {
          const key = bundledSkillPathKey(realPath)
          if (key === sharedCanonicalKey) {
            return source.name
          }
          if (key === bundledSkillPathKey(formerShared)) {
            return name
          }
          return null
        })
        owned = state === 'released'
        otherBuildLink = state === 'other-build'
      }
    }
    if (forwarding) {
      const state = await targetState(join(root.path, source.name), (realPath) => {
        const key = bundledSkillPathKey(realPath)
        return key === canonical || (sharedCanonicalKey !== null && key === sharedCanonicalKey)
          ? source.name
          : null
      })
      owned = state === 'released'
      otherBuildLink = state === 'other-build'
    }
    const cloud = await hasCloudReceipt(stateDirectory, keys)
    if (cloud) {
      owned = false
      otherBuildLink = false
    }
    installed ||= owned || (!cloud && classified.folderClass === 'edited')
    const reason = (await hasPendingCloudTransaction(stateDirectory, keys))
      ? 'busy'
      : owned && !(await filesystem.canWrite(root.realPath))
        ? 'unwritable'
        : null
    if (!owned || reason) {
      if (
        !cloud &&
        classified.folderClass === 'edited' &&
        observed.kind === 'folder' &&
        observed.entries.length > 1 &&
        observed.skillDigest !== null &&
        (observed.skillDigest === digest || source.releasedDigests.includes(observed.skillDigest))
      ) {
        orcaTextBesideFiles.add(path)
      }
      if (root.role === 'shared' && forwarding && otherBuildLink && !reason) {
        continue
      }
      leaves.push({
        path,
        role: root.role,
        agents: root.agents,
        observed,
        kind: 'leave',
        cleanup: [],
        reason:
          reason ??
          (observed.kind === 'unreadable'
            ? 'unreadable'
            : otherBuildLink
              ? 'other-build'
              : classified.folderClass !== 'edited'
                ? 'other'
                : // A build from before the rename recorded these bytes under the former name.
                  !cloud &&
                    (await isOtherBuildCopy(
                      filesystem,
                      input.destination,
                      { name, releasedDigests: source.releasedDigests },
                      observed
                    ))
                  ? 'other-build'
                  : 'edited')
      })
      continue
    }
    if (root.role === 'shared' && forwarding) {
      continue
    }
    previous.push({
      path,
      observed,
      ...(root.role === 'shared'
        ? filesystem.supportsLinks
          ? { forward: true }
          : { retain: true }
        : {})
    })
  }
  for (const name of source.aliases ?? []) {
    const path = join(root.path, name)
    const classified = await classifyBundledSkillPath(filesystem, path, source, digest)
    const recovery = await recoverySiblings(
      filesystem,
      { ...source, name },
      digest,
      root,
      classified.observed.kind === 'absent'
    )
    if (recovery.restoreFrom || recovery.cleanup.length) {
      installed = true
      const keys = stateKeysFor(path, join(root.realPath, name))
      const reason = (await hasPendingCloudTransaction(stateDirectory, keys))
        ? 'busy'
        : !(await filesystem.canWrite(root.realPath))
          ? 'unwritable'
          : null
      leaves.push({
        path,
        role: root.role,
        agents: root.agents,
        observed: classified.observed,
        ...(reason
          ? { kind: 'leave', reason, cleanup: [] }
          : { kind: recovery.restoreFrom ? 'restore' : 'keep', ...recovery })
      })
    }
  }
  return { installed, previous, leaves, orcaTextBesideFiles }
}

/**
 * Beside a kept copy, a former-name folder that is not this skill is the user's own, not a blocker.
 * A stale former copy stays listed so the user decides on it when it sits beside a copy holding an
 * agent's files, or itself holds Orca's text (no cloud receipt) beside other files: that is this
 * skill's old copy with the user's files in it, not the user's own skill.
 */
export function formerLeavesBesideKeep(
  former: { leaves: BundledSkillOp[]; orcaTextBesideFiles: ReadonlySet<string> },
  besideAgentFiles: boolean
): BundledSkillOp[] {
  return former.leaves.filter(
    (stale) =>
      stale.reason !== 'other' &&
      (besideAgentFiles || stale.reason !== 'edited' || former.orcaTextBesideFiles.has(stale.path))
  )
}
