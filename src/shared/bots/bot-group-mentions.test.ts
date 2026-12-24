import { describe, expect, it } from 'vitest'
import { formatNativeChatFileReference } from '../native-chat/input/composer/agent-image-paste'
import { botGroupAudience, botGroupReplyMentions } from './bot-group-mentions'
import type { BotGroup } from './bot-group-schema'

const bots = [
  { id: 'bot-alice', name: 'Alice' },
  { id: 'bot-bob', name: 'Bob' }
]
const group: Pick<BotGroup, 'members' | 'replyMode'> = {
  members: [
    { botId: 'bot-alice', sessionId: 'session-alice' },
    { botId: 'bot-bob', sessionId: 'session-bob' }
  ],
  replyMode: { kind: 'bot', botId: 'bot-bob' }
}

describe('file references beside quoted prose', () => {
  it.each([
    ['Check `@/src/app.ts` and ask @Alice to run `pnpm test`'],
    ['Look at "@/etc/hosts" and ask @Alice to check "status"'],
    ['Look at “@~/notes.md” and ask @Alice to check “status”'],
    ['Open @/a.ts` and ask @Alice to run `pnpm test`']
  ])('still addresses the member named between them: %s', (text) => {
    expect(botGroupAudience(text, group, bots)).toEqual(['bot-alice'])
  })

  it.each(['/a/@Alice', '/a b/@Alice', '/a "b"/@Alice', `/a "b" 'c'/@Alice`, 'C:\\a b\\@Alice'])(
    'keeps the file reference written for %s from addressing anyone',
    (path) => {
      const text = `${formatNativeChatFileReference(path)} \`x\` "y"`
      expect(botGroupAudience(text, group, bots)).toEqual(['bot-bob'])
    }
  )

  it.each(['/a/@Alice/x.png', '/a "b"/@Alice', 'C:\\a b\\@Alice'])(
    'keeps the file reference written for %s masked after a stray quote',
    (path) => {
      const text = `the 5" screen ${formatNativeChatFileReference(path)} more`
      expect(botGroupAudience(text, group, bots)).toEqual(['bot-bob'])
      expect(botGroupReplyMentions(text, group, bots, 'bot-bob')).toEqual([])
    }
  )

  it.each([
    'The 27" monitor flickers. @Alice can you check',
    'Use 2" margins. @Alice compare @"/a b.pdf" and'
  ])('still addresses a member named after a stray quote and before a quoted path: %s', (lead) => {
    const text = `${lead} ${formatNativeChatFileReference('/Users/me/Desktop/Screen Shot 1.png')}`
    expect(botGroupAudience(text, group, bots)).toEqual(['bot-alice'])
    expect(botGroupReplyMentions(text, group, bots, 'bot-bob')).toEqual([
      { id: 'bot-alice', start: text.indexOf('@Alice') }
    ])
  })

  it('hands a reply off to a member named after a quoted path', () => {
    const reply = 'Look at "@/etc/hosts" and ask @Alice to check "status"'
    expect(botGroupReplyMentions(reply, group, bots, 'bot-bob')).toEqual([
      { id: 'bot-alice', start: reply.indexOf('@Alice') }
    ])
  })
})

describe('Chinese mentions', () => {
  const squad = [
    { id: 'pm', name: '产品经理' },
    { id: 'pm-2', name: '产品经理 2', handle: '产品经理' },
    { id: 'be', name: '后端工程师', templateId: 'squad-backend' },
    { id: 'data', name: '数据分析师', handle: '数据' }
  ]
  const room: Pick<BotGroup, 'members' | 'replyMode'> = {
    members: squad.map(({ id }) => ({ botId: id, sessionId: `session-${id}` })),
    replyMode: { kind: 'bot', botId: 'pm' }
  }

  it.each([
    ['@后端工程师，只回复"收到"', ['be']],
    ['@后端工程师只回复"收到"', ['be']],
    ['@后端 只回复"收到"', ['be']],
    ['@数据：看一下', ['data']],
    ['请让@后端工程师，只回复"收到"', ['be']],
    ['@后端工程师，@数据。一起看', ['be', 'data']],
    ['@产品经理 看一下', ['pm']],
    ['@产品经理 2，看一下', ['pm-2']],
    ['升级 @types/node 这个包', ['pm']]
  ])('%s reaches %j', (text, ids) => {
    expect(botGroupAudience(text, room, squad)).toEqual(ids)
  })

  it.each(['@设计师 看一下', '请让@设计师，看一下'])('refuses an unknown member: %s', (text) => {
    expect(() => botGroupAudience(text, room, squad)).toThrow()
  })

  it('hands a reply off by handle, with no space after the name', () => {
    expect(botGroupReplyMentions('已完成。@后端请接着做', room, squad, 'pm')).toEqual([
      { id: 'be', start: 4 }
    ])
  })
})
