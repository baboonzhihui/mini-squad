// What a test window's bots run in place of OpenCode: it speaks `opencode acp` and answers every
// message with one fixed line, so chats work with no agent installed and nothing spent.
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { z } from 'zod'

const VERSION = '1.18.31'
const MODEL = { modelId: 'test/sample', name: 'test/Sample replies' }
const REPLY = process.env.LANG?.startsWith('zh')
  ? '这是测试窗口的示例回复，没有调用真实模型。'
  : 'This is a sample reply from the test window. No real model was called.'

const Frame = z.object({
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string().optional(),
  params: z.object({ sessionId: z.string().optional() }).optional()
})

function send(frame: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...frame })}\n`)
}

function answer(line: string): void {
  let frame: z.infer<typeof Frame>
  try {
    frame = Frame.parse(JSON.parse(line))
  } catch {
    return
  }
  const { id, method, params } = frame
  if (id === undefined || method === undefined) {
    return
  }
  const models = { currentModelId: MODEL.modelId, availableModels: [MODEL] }
  switch (method) {
    case 'initialize':
      return send({
        id,
        result: {
          protocolVersion: 1,
          agentCapabilities: { loadSession: true, promptCapabilities: { image: true } },
          agentInfo: { name: 'OpenCode', version: VERSION }
        }
      })
    case 'session/new':
      return send({ id, result: { sessionId: `ses_${randomUUID()}`, models } })
    case 'session/load':
      return send({ id, result: { models } })
    case 'session/prompt':
      send({
        method: 'session/update',
        params: {
          sessionId: params?.sessionId,
          update: {
            sessionUpdate: 'agent_message_chunk',
            messageId: `msg_${randomUUID()}`,
            content: { type: 'text', text: REPLY }
          }
        }
      })
      return send({ id, result: { stopReason: 'end_turn' } })
    default:
      send({ id, error: { code: -32601, message: 'Method not found' } })
  }
}

if (process.argv.includes('--version')) {
  process.stdout.write(`${VERSION}\n`)
} else if (process.argv[2] === 'models') {
  process.stdout.write(`${MODEL.modelId}\n${JSON.stringify({ name: 'Sample replies' }, null, 2)}\n`)
} else {
  createInterface({ input: process.stdin })
    .on('line', answer)
    .on('close', () => process.exit(0))
}
