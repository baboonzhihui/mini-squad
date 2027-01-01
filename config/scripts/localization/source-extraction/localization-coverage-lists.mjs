import fs from 'node:fs/promises'
import path from 'node:path'

function candidateSignature(entry) {
  return JSON.stringify({
    filePath: entry.filePath,
    kind: entry.kind,
    text: entry.text,
    dynamic: entry.dynamic
  })
}

function countBySignature(reports) {
  const counts = new Map()
  for (const report of reports) {
    const signature = candidateSignature(report)
    counts.set(signature, (counts.get(signature) ?? 0) + 1)
  }
  return counts
}

export async function readCoverageList(root, listPath) {
  const raw = await fs.readFile(path.resolve(root, listPath), 'utf8')
  return JSON.parse(raw)
}

/** An entry with only a path and a reason allowlists a whole file (agent- or CLI-facing text). */
export function findNewCandidates(reports, allowlist) {
  const allowedFiles = new Set(
    allowlist.filter((entry) => entry.kind === undefined).map((entry) => entry.filePath)
  )
  const allowedCounts = new Map(allowlist.map((entry) => [candidateSignature(entry), entry.count]))
  const seenCounts = countBySignature(reports)
  const newCandidates = []

  for (const report of reports) {
    if (allowedFiles.has(report.filePath)) {
      continue
    }
    const signature = candidateSignature(report)
    const seenCount = seenCounts.get(signature) ?? 0
    const allowedCount = allowedCounts.get(signature) ?? 0
    if (seenCount > allowedCount) {
      newCandidates.push(report)
      seenCounts.set(signature, seenCount - 1)
    }
  }

  return newCandidates
}

export function summarizePendingEntries(reports, pending) {
  const seenCounts = countBySignature(reports)
  let remaining = 0
  const stale = []
  for (const entry of pending) {
    if (entry.kind === undefined) {
      continue
    }
    const signature = candidateSignature(entry)
    const seen = seenCounts.get(signature) ?? 0
    const allowed = entry.count ?? 0
    remaining += Math.min(seen, allowed)
    if (allowed > seen) {
      stale.push({ ...entry, remaining: seen })
    }
  }
  return { remaining, stale }
}
