import { homedir } from 'node:os'
import { dirname, join, basename } from 'node:path'
import { pathSegments } from './session-file-discovery'
import type { AiVaultAgent } from '../../../shared/ai-vault/contracts/ai-vault-types'
import type { AiVaultFileDeletableAgent } from '../../../shared/ai-vault/contracts/ai-vault-session-deletion'
import { GROK_AGENT_SOURCE } from '../scanners/grok/session-scanner-grok-sources'
import {
  codexHomeForSessionsDir,
  uniqueCodexSessionsDirs
} from '../scanners/codex/session-scanner-codex-paths'
import { codexSessionRootRank } from '../scanners/codex/codex-session-root-dedup'
import { cursorChatMetaPath } from '../scanners/cursor/session-scanner-cursor-chat-meta'
import { DEFAULT_CURSOR_PROJECTS_DIR } from '../scanners/cursor/session-scanner-cursor-desktop-projects'
import { defaultDevinCliDirectory } from '../scanners/devin/session-scanner-devin-sources'
import { devinSessionsDbDependencyPath } from '../scanners/devin/session-scanner-devin-db'
import { resolveKimiSessionsDir } from '../scanners/kimi/session-scanner-kimi-paths'

import { OPENCLAW_AGENT_SOURCE } from '../scanners/openclaw/openclaw-session-layout'
import { isOmpConversationDirectory } from '../scanners/omp/session-scanner-omp-subagent-transcripts'
import {
  claudeProjectsRootDirs,
  codexHomeSessionsDir,
  ompSessionsRootDirs,
  sessionRootDirs,
  wslHomeSessionDirs
} from './session-scanner-roots'
import { isClaudeProjectBucketDirectory } from '../scanners/claude/claude-project-dir-encoding'
import type { AiVaultScanOptions, FileWithMtime } from '../session-scanner-types'
import { ANTIGRAVITY_SESSION_SOURCE } from '../scanners/antigravity/session-scanner-antigravity-sources'
import {
  normalizeAgentSessionsDir,
  primeAgentSessionsDirFromEnv
} from './agent-session-directories'

export const DEFAULT_CODEX_HOME_DIR = join(homedir(), '.codex')
const ROVO_SESSIONS_DIR = join(homedir(), '.rovodev', 'sessions')
export function piSessionHistorySessionsDir(): string {
  return normalizeAgentSessionsDir(
    process.env.PI_CODING_AGENT_DIR?.trim() || join(homedir(), '.pi', 'agent', 'sessions'),
    '.pi'
  )
}
const PRIME_AGENT_SESSIONS_DIR = primeAgentSessionsDirFromEnv()
const EMPTY_AGENT_SOURCE: AiVaultAgentSource = { rootDirs: () => [], extensions: [] }

/** Shared discovery rules constrain which paths the delete validator accepts. */
export type AiVaultAgentSource = {
  // Resolve lazily: module-time Grok resolution breaks cross-chunk initialization ordering.
  rootDirs: (options: AiVaultScanOptions, wslHomeDirs: readonly string[]) => string[]
  extensions: readonly string[]
  filePredicate?: (filePath: string) => boolean
  selectFiles?: (files: readonly FileWithMtime[]) => FileWithMtime[]
  // Sidecar stats affect freshness and recency; async resolution supports non-derived paths.
  contentDependencyPath?: (filePath: string) => string | undefined | Promise<string | undefined>
  // Return false to skip a directory; depth 0 is a child of the root.
  directoryPredicate?: (name: string, depth: number) => boolean
  // Share the per-agent limit across alternate roots for one install.
  mergeRootDiscoveries?: boolean
  // Skip a root that resolves (symlink or junction) to an earlier one.
  dedupeRealRootDirs?: boolean
}

type AiVaultAgentSourceTable = Record<
  Exclude<AiVaultFileDeletableAgent, 'antigravity'>,
  AiVaultAgentSource
> &
  Partial<Record<AiVaultAgent, AiVaultAgentSource>>

// OpenCode and Antigravity use dedicated discovery for their storage layouts.
export const AI_VAULT_AGENT_SOURCES: AiVaultAgentSourceTable = {
  claude: {
    rootDirs: (options, wslHomeDirs) =>
      claudeProjectsRootDirs({
        claudeProjectsDir: options.claudeProjectsDir,
        wslHomeDirs,
        claudeProfileProjectsDirs: options.claudeProfileProjectsDirs
      }),
    extensions: ['.jsonl'],
    // Subagent transcripts are read under their parent instead of duplicating History rows.
    directoryPredicate: isClaudeProjectBucketDirectory,
    // Account homes link their projects folder to the user's shared one.
    dedupeRealRootDirs: true
  },
  qoder: EMPTY_AGENT_SOURCE,
  codebuddy: EMPTY_AGENT_SOURCE,
  codex: {
    rootDirs: (options, wslHomeDirs) => {
      const defaultHome = options.defaultCodexHomeDir ?? DEFAULT_CODEX_HOME_DIR
      const rank = (dir: string) => codexSessionRootRank(codexHomeForSessionsDir(dir, defaultHome))
      // Linked roots keep their first spelling, so it must be the home listing prefers.
      return uniqueCodexSessionsDirs([
        options.codexSessionsDir ?? codexHomeSessionsDir(),
        ...wslHomeSessionDirs('codex', wslHomeDirs),
        ...(options.additionalCodexSessionsDirs ?? [])
      ]).sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))
    },
    // Codex archives rollouts idle 7+ days as .jsonl.zst (#40312); only rollout-named archives.
    extensions: ['.jsonl', '.zst'],
    filePredicate: (filePath) =>
      !filePath.toLowerCase().endsWith('.zst') ||
      /^rollout-.+\.jsonl\.zst$/.test(basename(filePath)),
    // Managed account homes link their sessions folder to the shared one.
    dedupeRealRootDirs: true
  },
  gemini: EMPTY_AGENT_SOURCE,
  copilot: EMPTY_AGENT_SOURCE,
  cursor: {
    rootDirs: (options, wslHomeDirs) =>
      sessionRootDirs(options.cursorProjectsDir ?? DEFAULT_CURSOR_PROJECTS_DIR, wslHomeDirs, [
        '.cursor',
        'projects'
      ]),
    extensions: ['.jsonl'],
    filePredicate: (filePath) => pathSegments(filePath).includes('agent-transcripts'),
    contentDependencyPath: cursorChatMetaPath
  },
  grok: GROK_AGENT_SOURCE,
  devin: {
    rootDirs: (options, wslHomeDirs) => [
      ...(options.devinTranscriptsDir
        ? [options.devinTranscriptsDir]
        : [
            join(defaultDevinCliDirectory(), 'transcripts'),
            join(defaultDevinCliDirectory(), 'agent_logs')
          ]),
      ...[
        ...(options.devinAccountCliDirs ?? []),
        ...wslHomeDirs.map((home) => join(home, '.local', 'share', 'devin', 'cli'))
      ].flatMap((cliDir) => ['transcripts', 'agent_logs'].map((dir) => join(cliDir, dir)))
    ],
    mergeRootDiscoveries: true,
    extensions: ['.json'],
    // Database-only title or visibility changes must refresh sessions without rereading transcripts.
    contentDependencyPath: devinSessionsDbDependencyPath
  },
  jcode: EMPTY_AGENT_SOURCE,
  kiro: EMPTY_AGENT_SOURCE,
  rovo: {
    rootDirs: (options, wslHomeDirs) =>
      sessionRootDirs(options.rovoSessionsDir ?? ROVO_SESSIONS_DIR, wslHomeDirs, [
        '.rovodev',
        'sessions'
      ]),
    extensions: ['.json'],
    filePredicate: (filePath) => basename(filePath) === 'metadata.json'
  },
  pi: {
    rootDirs: (options, wslHomeDirs) =>
      sessionRootDirs(options.piSessionsDir ?? piSessionHistorySessionsDir(), wslHomeDirs, [
        '.pi',
        'agent',
        'sessions'
      ]),
    extensions: ['.jsonl'],
    // OMP inherits PI_CODING_AGENT_DIR, so Pi's folder can hold OMP's task artifacts.
    directoryPredicate: isOmpConversationDirectory
  },
  omp: {
    rootDirs: (options, wslHomeDirs) =>
      ompSessionsRootDirs({ ompSessionsDir: options.ompSessionsDir, wslHomeDirs }),
    extensions: ['.jsonl'],
    directoryPredicate: isOmpConversationDirectory
  },
  'prime-agent': {
    rootDirs: (options, wslHomeDirs) =>
      sessionRootDirs(options.primeAgentSessionsDir ?? PRIME_AGENT_SESSIONS_DIR, wslHomeDirs, [
        '.prime',
        'agent',
        'sessions'
      ]),
    extensions: ['.jsonl']
  },
  openclaw: OPENCLAW_AGENT_SOURCE,
  droid: EMPTY_AGENT_SOURCE,
  cline: EMPTY_AGENT_SOURCE,
  kimi: {
    rootDirs: (options, wslHomeDirs) =>
      sessionRootDirs(resolveKimiSessionsDir(options.kimiSessionsDir), wslHomeDirs, [
        '.kimi-code',
        'sessions'
      ]),
    extensions: ['.json'],
    // Match session state files rather than sibling agent wire transcripts.
    filePredicate: (filePath) =>
      basename(filePath) === 'state.json' && basename(dirname(filePath)).startsWith('session_')
  },
  muse: EMPTY_AGENT_SOURCE,
  dsh: EMPTY_AGENT_SOURCE
}

export function sessionDeleteAgentSource(agent: AiVaultFileDeletableAgent): AiVaultAgentSource {
  return agent === 'antigravity' ? ANTIGRAVITY_SESSION_SOURCE : AI_VAULT_AGENT_SOURCES[agent]
}

// The Pi walk labels the OMP transcripts it reads, so an OMP row can sit under Pi's roots too.
export function sessionRowRootDirs(
  agent: AiVaultFileDeletableAgent,
  options: AiVaultScanOptions,
  wslHomeDirs: readonly string[]
): string[] {
  const roots = sessionDeleteAgentSource(agent).rootDirs(options, wslHomeDirs)
  return agent === 'omp'
    ? [...roots, ...AI_VAULT_AGENT_SOURCES.pi.rootDirs(options, wslHomeDirs)]
    : roots
}
