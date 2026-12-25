// The caller's stdin, stdout and stderr, carried over the launcher's pipe.
import { Console } from 'node:console'
import type { Socket } from 'node:net'
import { Readable, Writable } from 'node:stream'
import {
  encodeWarmCliFrame,
  WARM_CLI_FRAME,
  WarmCliFrameReader,
  type WarmCliHello
} from '../../shared/cli/warm-cli-protocol'

function outputStream(
  socket: Socket,
  type: typeof WARM_CLI_FRAME.stdout | typeof WARM_CLI_FRAME.stderr,
  isTTY: boolean
): Writable {
  const stream = new Writable({
    decodeStrings: true,
    write: (chunk: Buffer, _encoding, callback) => {
      socket.write(encodeWarmCliFrame(type, chunk), callback)
    }
  })
  return Object.assign(stream, isTTY ? { isTTY } : {})
}

function inputStream(socket: Socket, isTTY: boolean): Readable {
  const reader = new WarmCliFrameReader()
  const stream = new Readable({
    read: () => {
      // The reply is all that keeps a command waiting for input alive.
      socket.ref()
      socket.write(encodeWarmCliFrame(WARM_CLI_FRAME.stdinRequest))
    }
  })
  socket.on('data', (chunk: Buffer) => {
    for (const frame of reader.push(chunk)) {
      if (frame.type === WARM_CLI_FRAME.stdinChunk) {
        socket.unref()
        stream.push(frame.payload.length > 0 ? frame.payload : null)
      }
    }
  })
  return Object.assign(stream, isTTY ? { isTTY } : {})
}

export function installWarmCliStreams(
  socket: Socket,
  hello: Pick<WarmCliHello, 'stdinIsTty' | 'stdoutIsTty' | 'stderrIsTty'>
): { release: () => void } {
  const stdout = outputStream(socket, WARM_CLI_FRAME.stdout, hello.stdoutIsTty)
  const stderr = outputStream(socket, WARM_CLI_FRAME.stderr, hello.stderrIsTty)
  const stdin = inputStream(socket, hello.stdinIsTty)
  for (const [name, value] of Object.entries({ stdin, stdout, stderr })) {
    Object.defineProperty(process, name, { configurable: true, value })
  }
  globalThis.console = new Console({ stdout, stderr })
  return {
    // Lets the process end by itself once the command has nothing left to do.
    release: () => {
      socket.unref()
    }
  }
}
