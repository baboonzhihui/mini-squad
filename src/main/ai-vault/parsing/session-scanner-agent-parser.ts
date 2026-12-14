import {
  throwIfAiVaultScanCancelled,
  waitForAiVaultScan
} from '../scan-lifecycle/ai-vault-scan-cancellation'
import type { AiVaultSession } from '../../../shared/ai-vault/contracts/ai-vault-types'
import { parseDevinSessionFile } from '../scanners/devin/session-scanner-devin-parser'
import { parseAntigravitySessionFile } from '../scanners/antigravity/session-scanner-antigravity-parser'
import { parseGrokSessionFile } from '../scanners/grok/session-scanner-grok-parser'
import { parseGrokAgentHostSessionFile } from '../scanners/grok/session-scanner-grok-agent-host-parser'
import { grokAgentHostMetadataPath } from '../scanners/grok/session-scanner-grok-agent-host-paths'
import {
  parseMessageGraphSessionFile,
  parseRovoSessionFile
} from '../scanners/session-scanner-graph-parsers'
import { parseKimiSessionFile } from '../scanners/kimi/session-scanner-kimi-parser'
import { splitOpenCodeSqliteCandidate } from '../../../shared/agent-session/lifecycle/provider-handles/opencode-sqlite-session-path'
import {
  captureForHost,
  parseForHost
} from '../scanners/opencode/reader-transport/session-scanner-opencode-sqlite-worker-spawn'
import { parseClaudeSessionFile } from '../scanners/claude/session-scanner-primary-parsers'
import { parseCodexSessionFile } from '../scanners/codex/session-scanner-codex-parser'
import { parseCursorSessionFile } from '../scanners/cursor/session-scanner-cursor-parser'
import { parseCursorAcpSessionFile } from '../scanners/cursor/session-scanner-cursor-acp-sessions'
import { isCursorAcpSessionStorePath } from '../../../shared/ai-vault/session-display/cursor-acp-session-path'
import { splitOrcaJournalSessionPath } from '../../../shared/ai-vault/session-display/orca-journal-session-path'
import { parseOrcaJournalSession } from '../scanners/orca-journal/session-scanner-orca-journal-parser'
import { parseOpenCodeSessionFile } from '../scanners/opencode/session-scanner-opencode-parser'
import type { SqliteReaderAgent } from '../scanners/opencode/reader-transport/session-scanner-opencode-sqlite-worker-protocol'
import type { SessionFileCandidate } from '../session-scanner-types'
import type { TranscriptMessageSink } from '../transcripts/session-transcript-consumers'
import type { SkippedTranscriptRecord } from '../transcripts/session-transcript-record-budget'

/** Listing needs only a preview; active message sinks require the full transcript. */
async function readOpenCodeSqliteCandidate(
  sqliteCandidate: { dbPath: string; sessionId: string },
  platform: NodeJS.Platform,
  messages?: TranscriptMessageSink,
  signal?: AbortSignal,
  agent?: SqliteReaderAgent
): Promise<AiVaultSession | null> {
  throwIfAiVaultScanCancelled(signal)
  const request = { ...sqliteCandidate, platform, signal, agent }
  if (!messages?.active) {
    const session = await waitForAiVaultScan(parseForHost(request), signal)
    throwIfAiVaultScanCancelled(signal)
    return session
  }
  const result = await waitForAiVaultScan(captureForHost(request), signal)
  if (result.incomplete) {
    messages.markIncomplete?.()
    return result.session
  }
  for (const message of result.messages) {
    throwIfAiVaultScanCancelled(signal)
    messages.push(message)
    await waitForAiVaultScan(messages.drain?.() ?? Promise.resolve(), signal)
  }
  throwIfAiVaultScanCancelled(signal)
  return result.session
}

export async function parseAgentSessionFile(
  candidate: SessionFileCandidate,
  platform: NodeJS.Platform,
  messages?: TranscriptMessageSink,
  signal?: AbortSignal,
  onSkippedRecords?: (records: SkippedTranscriptRecord[]) => void
): Promise<AiVaultSession | null> {
  const orcaJournal = splitOrcaJournalSessionPath(candidate.file.path)
  if (orcaJournal) {
    return parseOrcaJournalSession({
      ...orcaJournal,
      platform,
      messages,
      signal,
      folderWorkspacePathsById: candidate.folderWorkspacePathsById
    })
  }
  switch (candidate.agent) {
    case 'claude':
      return parseClaudeSessionFile(candidate.file, platform, messages)
    case 'codex':
      return parseCodexSessionFile(
        candidate.file,
        platform,
        candidate.codexHome,
        undefined,
        messages
      )
    case 'antigravity':
      return parseAntigravitySessionFile(
        candidate.file,
        platform,
        messages,
        signal,
        onSkippedRecords
      )
    case 'cursor':
      return isCursorAcpSessionStorePath(candidate.file.path)
        ? parseCursorAcpSessionFile(candidate.file, platform, signal)
        : parseCursorSessionFile(candidate.file, platform, messages)
    case 'opencode': {
      // Synthetic db#id paths identify SQLite sessions; real paths retain the legacy JSON parser.
      const sqliteCandidate = splitOpenCodeSqliteCandidate(candidate.file.path)
      if (sqliteCandidate) {
        return readOpenCodeSqliteCandidate(sqliteCandidate, platform, messages, signal)
      }
      return parseOpenCodeSessionFile(candidate.file, platform, messages, signal)
    }
    case 'opencode2': {
      const sqliteCandidate = splitOpenCodeSqliteCandidate(candidate.file.path)
      if (sqliteCandidate) {
        return readOpenCodeSqliteCandidate(sqliteCandidate, platform, messages, signal, 'opencode2')
      }
      return null
    }
    case 'zcode': {
      const sqliteCandidate = splitOpenCodeSqliteCandidate(candidate.file.path, 'zcode')
      return sqliteCandidate
        ? readOpenCodeSqliteCandidate(sqliteCandidate, platform, messages, signal, 'zcode')
        : null
    }
    case 'grok':
      return grokAgentHostMetadataPath(candidate.file.path)
        ? parseGrokAgentHostSessionFile(candidate.file, platform, messages, signal)
        : parseGrokSessionFile(candidate.file, platform, messages, signal)
    case 'hermes': {
      const sqliteCandidate = splitOpenCodeSqliteCandidate(candidate.file.path, 'hermes')
      return sqliteCandidate
        ? readOpenCodeSqliteCandidate(sqliteCandidate, platform, messages, signal, 'hermes')
        : null
    }
    case 'rovo':
      return parseRovoSessionFile(candidate.file, platform, messages, signal)
    case 'openclaw':
      return parseMessageGraphSessionFile('openclaw', candidate.file, platform, messages)
    case 'pi':
      return parseMessageGraphSessionFile('pi', candidate.file, platform, messages)
    case 'omp':
      return parseMessageGraphSessionFile('omp', candidate.file, platform, messages)
    case 'prime-agent':
      return parseMessageGraphSessionFile('prime-agent', candidate.file, platform, messages)
    case 'devin': {
      const sqliteCandidate = splitOpenCodeSqliteCandidate(candidate.file.path, 'devin')
      return sqliteCandidate
        ? readOpenCodeSqliteCandidate(sqliteCandidate, platform, messages, signal, 'devin')
        : parseDevinSessionFile(candidate.file, platform, messages, signal)
    }
    case 'kimi':
      return parseKimiSessionFile(candidate.file, platform, messages, signal)
    case 'qoder':
    case 'codebuddy':
    case 'gemini':
    case 'copilot':
    case 'droid':
    case 'cline':
    case 'muse':
    case 'jcode':
    case 'kiro':
    case 'dsh':
      return null
  }
}
