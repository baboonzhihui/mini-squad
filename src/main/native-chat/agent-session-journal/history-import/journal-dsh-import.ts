import type { JournalPayloadLimits } from '../item-lifecycle/journal-payload-bounds'
import type { AdoptedTranscriptSource } from './adopted-transcript-source'
import type { RecordIdImportResult } from './journal-record-id-import'

export async function prepareDshImport(
  _sessionId: string,
  _options: { filePath?: string; source?: AdoptedTranscriptSource; signal?: AbortSignal },
  _limits: JournalPayloadLimits,
  _retainedBytes: number
): Promise<RecordIdImportResult> {
  return { ok: false, error: 'DSH session import is disabled.' }
}
