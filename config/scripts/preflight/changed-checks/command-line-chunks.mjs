// Windows caps a command line near 32K characters.
const MAX_PATH_ARGUMENT_CHARS = 24_000

/** Runs `scan` over the files, as many at a time as a command line takes, and joins what it finds. */
export function scanInChunks(files, scan, limit = MAX_PATH_ARGUMENT_CHARS) {
  const chunks = [[]]
  let length = 0
  for (const file of files) {
    if (length > 0 && length + file.length + 1 > limit) {
      chunks.push([])
      length = 0
    }
    chunks.at(-1).push(file)
    length += file.length + 1
  }
  return chunks.flatMap(scan)
}
