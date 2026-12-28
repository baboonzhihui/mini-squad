import { describe, expect, it } from 'vitest'
import {
  formatSquadHandoffMarkdown,
  HandoffCircuitBreaker,
  parseSquadHandoffFromText,
  splitSquadHandoff
} from './handoff-protocol'

describe('squad 6-field handoff protocol', () => {
  it('parses a complete Markdown 6-field handoff block', () => {
    const text = [
      '@前端 请接力修复支付按钮连点问题：',
      '- **目标**：修复 Safari 支付按钮连点重复提交',
      '- **已完成**：已定位 CheckoutButton.tsx 缺少 loading 锁',
      '- **变更文件**：`src/components/CheckoutButton.tsx`, `server/api/pay.ts`',
      '- **待接力事项**：补充防抖与禁用态，并跑通前端单测',
      '- **约束与边界**：不修改接口入参结构，保持旧版客户端兼容',
      '- **验收标准**：pnpm tc:web 通过且连续点击仅发送 1 次请求'
    ].join('\n')

    const parsed = parseSquadHandoffFromText(text)
    expect(parsed.ok).toBe(true)
    if (parsed.ok) {
      expect(parsed.payload.changedFiles).toEqual([
        'src/components/CheckoutButton.tsx',
        'server/api/pay.ts'
      ])
      expect(formatSquadHandoffMarkdown(parsed.payload)).toContain('**验收标准**')
    }
  })

  it('takes the block out of the prose whole, continuation lines included', () => {
    const split = splitSquadHandoff(
      [
        '@前端 请接手。',
        '- **目标**：修复连点',
        '- **已完成**：定位到 `CheckoutButton`',
        '  - 复现步骤已写进待办',
        '- **变更文件**：`a.ts`（新增校验，处理空值）',
        '- **待接力事项**：补单测',
        '- **约束与边界**：不改接口',
        '- **验收标准**：单测通过',
        '',
        '有问题随时找我。'
      ].join('\n')
    )
    expect(split?.rest).toBe('@前端 请接手。\n\n有问题随时找我。')
    expect(split?.payload.completed).toBe('定位到 `CheckoutButton`\n- 复现步骤已写进待办')
    expect(split?.payload.changedFiles).toEqual(['`a.ts`（新增校验，处理空值）'])
  })

  it('reads fields written as headings, lists and all, up to the mention after them', () => {
    const split = splitSquadHandoff(
      [
        '@验收 首轮问题已修完，请复测。',
        '',
        '### 目标',
        '修复离线卡死',
        '',
        '### 2. 已完成',
        '1. **离线不卡死**：',
        '   - 约束：保留旧提示',
        '**变更文件**',
        '- `mobile/src/a.ts`',
        '- `mobile/src/b.ts`',
        '### 待接力事项（验收）',
        '断网后打开一次',
        '### 约束与边界',
        '不改接口',
        '### 验收标准',
        '- 不再转圈',
        '',
        '@验收 辛苦了'
      ].join('\n')
    )
    expect(split?.payload).toEqual({
      goal: '修复离线卡死',
      completed: '1. **离线不卡死**：\n   - 约束：保留旧提示',
      changedFiles: ['mobile/src/a.ts', 'mobile/src/b.ts'],
      nextAction: '断网后打开一次',
      constraints: '不改接口',
      acceptanceCriteria: '- 不再转圈'
    })
    expect(split?.rest).toBe('@验收 首轮问题已修完，请复测。\n\n@验收 辛苦了')
  })

  it.each([
    ['目标', '已完成', '修改文件', '下一步', '约束', '验收标准'],
    ['goal', 'completed', 'changed files', 'next action', 'constraints', 'acceptance criteria']
  ])('reads the labels real agents wrote: %s, %s, %s…', (...labels) => {
    const block = labels.map((label, index) => `- ${label}：内容 ${index}`).join('\n')
    expect(splitSquadHandoff(`@测试 请验收。\n\n${block}`)).toEqual({
      payload: {
        goal: '内容 0',
        completed: '内容 1',
        changedFiles: ['内容 2'],
        nextAction: '内容 3',
        constraints: '内容 4',
        acceptanceCriteria: '内容 5'
      },
      rest: '@测试 请验收。'
    })
  })

  it('reports missing fields when a handoff block is incomplete', () => {
    const parsed = parseSquadHandoffFromText('- 目标：修 bug\n- 已完成：看完了')
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) {
      expect(parsed.missingFields).toContain('changedFiles')
      expect(parsed.missingFields).toContain('nextAction')
      expect(parsed.missingFields).toContain('constraints')
      expect(parsed.missingFields).toContain('acceptanceCriteria')
    }
  })
})

describe('HandoffCircuitBreaker', () => {
  it('trips on ping-pong loops between two bots', () => {
    const breaker = new HandoffCircuitBreaker({ maxHops: 8, maxEdgeRepeats: 2 })
    expect(breaker.recordAndCheck('g1', 'req-1', 'fe', 'be').allowed).toBe(true)
    expect(breaker.recordAndCheck('g1', 'req-1', 'be', 'fe').allowed).toBe(true)
    expect(breaker.recordAndCheck('g1', 'req-1', 'fe', 'be').allowed).toBe(true)
    const tripped = breaker.recordAndCheck('g1', 'req-1', 'fe', 'be')
    expect(tripped.allowed).toBe(false)
    if (!tripped.allowed) {
      expect(tripped.reason).toBe('ping_pong_loop_detected')
    }
  })

  it('lets a fix-and-recheck exchange go on while each hand-off says something new', () => {
    const breaker = new HandoffCircuitBreaker({ maxHops: 12, maxEdgeRepeats: 2 })
    const fixes = [
      '第一批六项都做完了，请按列表逐条验收',
      '离线卡死已经修好，改了启动时的判断，请复测第二项',
      '长名字截断也处理了，状态文字固定宽度，请做最后一次验收'
    ]
    for (const fix of fixes) {
      expect(breaker.recordAndCheck('g1', 'req-3', 'dev', 'qa', fix).allowed).toBe(true)
      expect(breaker.recordAndCheck('g1', 'req-3', 'qa', 'dev', `还有问题：${fix}`).allowed).toBe(
        true
      )
    }
    const again = `${fixes[2]}。`
    expect(breaker.recordAndCheck('g1', 'req-3', 'dev', 'qa', again).allowed).toBe(true)
    expect(breaker.recordAndCheck('g1', 'req-3', 'dev', 'qa', again).allowed).toBe(false)
  })

  it('trips when maxHops is reached', () => {
    const breaker = new HandoffCircuitBreaker({ maxHops: 2, maxEdgeRepeats: 5 })
    expect(breaker.recordAndCheck('g1', 'req-2', 'pm', 'fe').allowed).toBe(true)
    expect(breaker.recordAndCheck('g1', 'req-2', 'fe', 'qa').allowed).toBe(true)
    const tripped = breaker.recordAndCheck('g1', 'req-2', 'qa', 'sec')
    expect(tripped.allowed).toBe(false)
    if (!tripped.allowed) {
      expect(tripped.reason).toBe('max_hops_exceeded')
    }
  })

  it("reports only the newest request, so an old trip doesn't mark a new one", () => {
    const breaker = new HandoffCircuitBreaker({ maxHops: 1 })
    breaker.recordAndCheck('g1', 'old', 'a', 'b')
    breaker.recordAndCheck('g1', 'old', 'b', 'a')
    expect(breaker.getGroupStatus('g1').tripped).toBe(true)
    breaker.begin('g1', 'new')
    expect(breaker.getGroupStatus('g1')).toEqual({
      maxHops: 1,
      hopCount: 0,
      total: 0,
      tripped: false
    })
    expect(breaker.recordAndCheck('g1', 'old', 'a', 'b').allowed).toBe(false)
  })
})
