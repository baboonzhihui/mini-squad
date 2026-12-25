import { describe, expect, it } from 'vitest'
import {
  decodeWarmCliHello,
  encodeWarmCliExit,
  encodeWarmCliFrame,
  WARM_CLI_FRAME,
  WarmCliFrameReader
} from './warm-cli-protocol'

const hello = (...fields: string[]): Buffer => Buffer.from(fields.join('\0'))

describe('warm CLI protocol', () => {
  it('reads frames whole however the pipe splits them', () => {
    const bytes = Buffer.concat([
      encodeWarmCliFrame(WARM_CLI_FRAME.stdout, Buffer.from('产品经理\n')),
      encodeWarmCliFrame(WARM_CLI_FRAME.stdinRequest),
      encodeWarmCliExit(-2)
    ])
    const reader = new WarmCliFrameReader()
    const frames = [...bytes].flatMap((byte) => reader.push(Buffer.from([byte])))
    expect(frames.map(({ type, payload }) => [type, payload.toString('hex')])).toEqual([
      ['O', 'e4baa7e59381e7bb8fe790860a'],
      ['S', ''],
      ['Q', 'feffffff']
    ])
  })

  it('keeps empty, multi-line and flag-like arguments and values holding "="', () => {
    expect(
      decodeWarmCliHello(
        hello('token', 'C:\\work', '011', '3', 'bot', '', '--body=a\nb', 'A=1=2', 'B=')
      )
    ).toEqual({
      token: 'token',
      cwd: 'C:\\work',
      stdinIsTty: false,
      stdoutIsTty: true,
      stderrIsTty: true,
      argv: ['bot', '', '--body=a\nb'],
      env: { A: '1=2', B: '' }
    })
  })

  it.each([
    ['fewer arguments than declared', hello('token', 'C:\\', '000', '2', 'bot')],
    ['no token', hello('', 'C:\\', '000', '0')],
    ['a bad count', hello('token', 'C:\\', '000', '-1')]
  ])('refuses a hello with %s', (_case, payload) => {
    expect(decodeWarmCliHello(payload)).toBeNull()
  })
})
