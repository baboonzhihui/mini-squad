// How the agent picker's search splits names into words, and how well a typed word fits them.

export const tokens = (value: string): string[] =>
  value
    .toLowerCase()
    .replace(/extra[\s-]*high/g, 'xhigh')
    .split(/[\s_\-/·]+/)
    .filter(Boolean)
// People type a version without the letters written onto it: `deepseek 4.1` for V4.1, `qwen 3.8` for Qwen3.8.
export const withBareVersions = (words: readonly string[]): string[] => [
  ...words,
  ...words.flatMap((word) => /^\p{L}+(\d.*)$/u.exec(word)?.[1] ?? [])
]
export const score = (word: string, values: readonly string[]): number =>
  values.includes(word)
    ? 2
    : word.length >= 2 && values.some((value) => value.startsWith(word))
      ? 1
      : 0
