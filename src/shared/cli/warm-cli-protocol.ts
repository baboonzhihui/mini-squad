// How the Windows launcher (native/windows-cli-launcher/src/warm_client.rs) hands one command to a
// CLI process that has already loaded its modules. Both ends ship together, so there is one version.
import { join } from 'node:path'

export const WARM_CLI_DIRECTORY = 'cli-warm'
/** A worker still loading: the launcher waits briefly for it instead of starting its own CLI. */
export const WARM_CLI_LOADING_SUFFIX = '.warming'
/** A worker to claim: the launcher opens this file alone and deletes it, so one command gets it. */
export const WARM_CLI_READY_SUFFIX = '.ready'

export function warmCliDirectory(userDataPath: string): string {
  return join(userDataPath, WARM_CLI_DIRECTORY)
}

export const WARM_CLI_FRAME = {
  hello: 'H',
  stdinChunk: 'I',
  /** Past this frame the command may have run, so the launcher must not run it again. */
  accepted: 'A',
  declined: 'N',
  stdout: 'O',
  stderr: 'E',
  /** Asks for one stdin chunk; the launcher's pipe handle cannot read and write at once. */
  stdinRequest: 'S',
  exit: 'Q'
} as const

export type WarmCliFrameType = (typeof WARM_CLI_FRAME)[keyof typeof WARM_CLI_FRAME]

const FRAME_HEADER_BYTES = 5

export function encodeWarmCliFrame(
  type: WarmCliFrameType,
  payload: Uint8Array = Buffer.alloc(0)
): Buffer {
  const frame = Buffer.allocUnsafe(FRAME_HEADER_BYTES + payload.length)
  frame.write(type, 0, 'latin1')
  frame.writeUInt32LE(payload.length, 1)
  frame.set(payload, FRAME_HEADER_BYTES)
  return frame
}

export function encodeWarmCliExit(code: number): Buffer {
  const payload = Buffer.allocUnsafe(4)
  payload.writeInt32LE(code, 0)
  return encodeWarmCliFrame(WARM_CLI_FRAME.exit, payload)
}

export class WarmCliFrameReader {
  private buffered: Buffer = Buffer.alloc(0)

  push(chunk: Buffer): { type: string; payload: Buffer }[] {
    this.buffered = this.buffered.length === 0 ? chunk : Buffer.concat([this.buffered, chunk])
    const frames: { type: string; payload: Buffer }[] = []
    let offset = 0
    while (this.buffered.length - offset >= FRAME_HEADER_BYTES) {
      const end = offset + FRAME_HEADER_BYTES + this.buffered.readUInt32LE(offset + 1)
      if (this.buffered.length < end) {
        break
      }
      frames.push({
        type: this.buffered.toString('latin1', offset, offset + 1),
        payload: this.buffered.subarray(offset + FRAME_HEADER_BYTES, end)
      })
      offset = end
    }
    this.buffered = this.buffered.subarray(offset)
    return frames
  }
}

export type WarmCliHello = {
  token: string
  cwd: string
  stdinIsTty: boolean
  stdoutIsTty: boolean
  stderrIsTty: boolean
  argv: string[]
  env: Record<string, string>
}

/** Fields joined by NUL, which no argument, path or environment entry can hold. */
export function decodeWarmCliHello(payload: Buffer): WarmCliHello | null {
  const [token, cwd, tty, argc, ...rest] = payload.toString('utf8').split('\0')
  const count = Number(argc)
  if (!token || !cwd || !/^[01]{3}$/.test(tty ?? '') || !Number.isInteger(count) || count < 0) {
    return null
  }
  if (rest.length < count) {
    return null
  }
  const env: Record<string, string> = {}
  for (const entry of rest.slice(count)) {
    const separator = entry.indexOf('=')
    if (separator > 0) {
      env[entry.slice(0, separator)] = entry.slice(separator + 1)
    }
  }
  return {
    token,
    cwd,
    stdinIsTty: tty[0] === '1',
    stdoutIsTty: tty[1] === '1',
    stderrIsTty: tty[2] === '1',
    argv: rest.slice(0, count),
    env
  }
}
