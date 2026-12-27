import { defineFixture } from '../../component-fixtures/component-fixture'
import { SquadHandoffCard } from './SquadHandoffCard'

const payload = {
  goal: '完成结账页折扣码接口：校验格式、过期时间与使用次数，无效时返回能直接显示的提示。',
  completed:
    '1. 新增 `applyDiscount`\n\n```ts\nexport async function applyDiscount(code: string, cart: Cart, options: { strict: boolean; locale: string }): Promise<Result> {}\n```',
  changedFiles: [
    'src/features/checkout/discount/services/application/handlers/apply-discount-code-with-expiry-and-usage-limit.handler.ts',
    'src/price.js'
  ],
  nextAction: '请验收无效、过期、超长三种折扣码',
  constraints: '不改支付流程',
  acceptanceCriteria: '无效折扣码返回提示'
}

/** As it arrives in a room: who takes over and the goal. */
export const closed = defineFixture({
  width: 480,
  render: () => <SquadHandoffCard payload={payload} recipients={['测试']} />
})

/** Opened in a narrow bubble: long paths and code wrap whole. */
export const open = defineFixture({
  width: 320,
  render: () => <SquadHandoffCard payload={payload} recipients={['测试']} />,
  interact: (frame) => frame.querySelector('button')?.click()
})
