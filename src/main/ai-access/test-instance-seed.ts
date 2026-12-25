// What a Squad started for testing opens with: bots, a group and a conversation to look at. No
// engine answers in it, so none of this costs anyone usage.
import { randomUUID } from 'node:crypto'
import type { Bot } from '../../shared/bot-types'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { runtimeBotGroups } from '../bots/bot-group-runtime'

const BOTS = [
  {
    name: '产品经理',
    specialty: '拆解需求，写清楚验收标准。',
    reply: '验收标准：折扣码可选填；无效时提示“折扣码不可用”，不影响继续支付。'
  },
  {
    name: '后端工程师',
    specialty: '实现接口和业务逻辑。',
    reply: '接口用 `POST /orders/discount`，返回折后价；无效时返回 422。'
  },
  {
    name: '测试工程师',
    specialty: '设计测试用例，验证功能。',
    reply: '我会覆盖三种情况：有效、无效、过期。'
  }
]

export type AiTestSeed = {
  bots: { id: string; name: string }[]
  group: { id: string; name: string }
}

export async function seedTestInstance(
  runtime: OrcaRuntimeService,
  projectIds: readonly string[]
): Promise<AiTestSeed> {
  const bots: Bot[] = []
  for (const { name, specialty } of BOTS) {
    bots.push(
      await runtime.bots.create({
        name,
        agent: 'opencode',
        skipKickoff: true,
        squad: true,
        seed: { purpose: specialty }
      })
    )
  }
  const groups = runtimeBotGroups(runtime)
  const group = await groups.create({
    name: '支付群',
    botIds: bots.map((bot) => bot.id),
    ...(projectIds[0] ? { projectId: projectIds[0] } : {})
  })
  groups.store.append({
    id: randomUUID(),
    groupId: group.id,
    author: { kind: 'owner' },
    text: '支付页要加一个折扣码输入框，大家看看怎么做。',
    createdAt: Date.now(),
    turns: group.members.flatMap((member, index) => {
      const bot = bots[index]
      return bot
        ? [
            {
              operationId: randomUUID(),
              botId: bot.id,
              botName: bot.name,
              avatar: bot.avatar,
              ...(bot.avatarColor ? { avatarColor: bot.avatarColor } : {}),
              ...(bot.avatarOutfit ? { avatarOutfit: bot.avatarOutfit } : {}),
              agent: bot.agent,
              sessionId: member.sessionId,
              reply: BOTS[index].reply,
              outcome: 'success',
              durationMs: 8_000
            }
          ]
        : []
    })
  })
  groups.changed(group.id)
  return {
    bots: bots.map(({ id, name }) => ({ id, name })),
    group: { id: group.id, name: group.name }
  }
}
