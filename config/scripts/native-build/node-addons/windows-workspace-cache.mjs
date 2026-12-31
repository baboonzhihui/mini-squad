import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import { resolveGitCommonDir } from '../../electron-installation/shared-dist-cache/shared-electron-dist-cache.mjs'
import { sharedTreeStagingPath } from '../../artifact-storage/atomic-publication/shared-tree-publish.mjs'
import { NATIVE_MODULE_WORKSPACES } from './native-dependency-lock-digest.mjs'

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function publish(file, bytes) {
  mkdirSync(dirname(file), { recursive: true })
  const staging = sharedTreeStagingPath(file)
  try {
    writeFileSync(staging, bytes)
    try {
      renameSync(staging, file)
    } catch (error) {
      // Windows can deny a simultaneous replacement even when another writer just won.
      if (!existsSync(file) || !readFileSync(file).equals(Buffer.from(bytes))) {
        throw error
      }
    }
  } finally {
    rmSync(staging, { force: true })
  }
}

function matches(file, key) {
  try {
    const bytes = readFileSync(file)
    if (readFileSync(`${file}.stamp`, 'utf8') === key + digest(bytes)) {
      return bytes
    }
  } catch {}
  return null
}

function entry(root, workspace, electronVersion, parent) {
  const dir = join(root, workspace)
  const name = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).name
  const binary = `orca_${name.slice('@orca/'.length).replaceAll('-', '_')}.node`
  const local = join(dir, 'build', 'Release', binary)
  const files = [
    'binding.gyp',
    'package.json',
    'node_modules/node-addon-api/package.json',
    ...readdirSync(join(dir, 'src'), { recursive: true, withFileTypes: true })
      .filter((item) => item.isFile())
      .map((item) => join(item.parentPath, item.name).slice(dir.length + 1))
      .sort()
  ]
  const key = digest(
    JSON.stringify([
      process.version,
      process.arch,
      electronVersion,
      files.map((file) => [file, digest(readFileSync(join(dir, file)))])
    ])
  )
  const cached = join(parent, key, binary)
  return {
    name,
    restore() {
      if (matches(local, key)) {
        return true
      }
      if (!existsSync(cached)) {
        return false
      }
      const data = readFileSync(cached)
      const bytes = data.subarray(64)
      if (data.subarray(0, 64).toString() !== digest(bytes)) {
        return false
      }
      publish(local, bytes)
      publish(`${local}.stamp`, key + digest(bytes))
      console.log(`[rebuild] Reused ${name}`)
      return true
    },
    save() {
      const bytes = readFileSync(local)
      const stamp = key + digest(bytes)
      publish(`${local}.stamp`, stamp)
      publish(cached, Buffer.concat([Buffer.from(digest(bytes)), bytes]))
    }
  }
}

export function windowsWorkspaceCache(root, electronVersion) {
  const entries = new Map()
  try {
    const parent = join(resolveGitCommonDir(root), 'orca-cache', 'windows-addons')
    for (const workspace of NATIVE_MODULE_WORKSPACES) {
      if (!existsSync(join(root, workspace, 'package.json'))) {
        continue
      }
      const addon = entry(root, workspace, electronVersion, parent)
      entries.set(addon.name, addon)
    }
  } catch (error) {
    console.warn('[rebuild] Workspace cache unavailable:', error.message)
  }
  return entries
}
