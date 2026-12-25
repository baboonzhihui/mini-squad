import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { format } from 'node:util'
import type { SquadTeam } from '../../../main/mcp-servers/squad-server/squad-team-tools'

const MAX_MATCHES = 100

/** A bot's own team commands and notes, run in this process as its chat. */
export class SquadMcpTeam implements SquadTeam {
  /** Output is caught by replacing the console, so commands take turns. */
  private last: Promise<unknown> = Promise.resolve()

  constructor(private readonly home: string) {}

  run(argv: string[]): Promise<{ ok: boolean; text: string }> {
    const result = this.last.then(() => this.runNow(argv))
    this.last = result.catch(() => {})
    return result
  }

  private async runNow(argv: string[]): Promise<{ ok: boolean; text: string }> {
    const { runCliMain } = await import('../../cli-main.js')
    const lines: string[] = []
    const { log, error } = console
    const { exitCode } = process
    const keep = (...args: unknown[]): void => void lines.push(format(...args))
    console.log = keep
    console.error = keep
    process.exitCode = undefined
    try {
      await runCliMain(argv, this.home)
      return { ok: !process.exitCode, text: lines.join('\n') }
    } finally {
      console.log = log
      console.error = error
      process.exitCode = exitCode
    }
  }

  async readMemory(words: string[]): Promise<string> {
    const index = await readFile(join(this.home, 'MEMORY.md'), 'utf8').catch(() => '')
    if (words.length === 0) {
      return index || '(MEMORY.md is empty)'
    }
    const wanted = words.map((word) => word.toLowerCase())
    const matches = [...linesWith(wanted, 'MEMORY.md', index)]
    for (const file of await this.noteFiles()) {
      const text = await readFile(join(this.home, file), 'utf8').catch(() => '')
      matches.push(...linesWith(wanted, file, text))
    }
    const shown = matches.slice(0, MAX_MATCHES).join('\n')
    return matches.length > MAX_MATCHES
      ? `${shown}\n(${matches.length - MAX_MATCHES} more; use rarer words)`
      : shown || 'No note has those words.'
  }

  async addMemory(lines: string[]): Promise<void> {
    const path = join(this.home, 'MEMORY.md')
    const current = (await readFile(path, 'utf8').catch(() => '')).split('\n')
    const today = new Date().toLocaleDateString('sv')
    const added = lines.map((line) => {
      const fact = line.replaceAll(/\s+/g, ' ').replace(/^ ?- /, '').trim()
      return /^\d{4}-\d{2}-\d{2}\b/.test(fact) ? `- ${fact}` : `- ${today} ${fact}`
    })
    // The file keeps the newest first, below its heading.
    const first = current.findIndex((line) => line.startsWith('- '))
    current.splice(first === -1 ? current.length : first, 0, ...added)
    await writeFile(path, `${current.join('\n').trimEnd()}\n`)
  }

  /** The notes and the journal; a checkout left deeper under memory/ is never walked. */
  private async noteFiles(): Promise<string[]> {
    const folders = ['memory', join('memory', 'journal')]
    const found = await Promise.all(
      folders.map(async (folder) => {
        const names = await readdir(join(this.home, folder)).catch(() => [])
        return names.filter((name) => name.endsWith('.md')).map((name) => join(folder, name))
      })
    )
    return found.flat()
  }
}

function* linesWith(words: string[], file: string, text: string): Generator<string> {
  for (const line of text.split('\n')) {
    const lower = line.toLowerCase()
    if (words.some((word) => lower.includes(word))) {
      yield `${file}: ${line.trim()}`
    }
  }
}
