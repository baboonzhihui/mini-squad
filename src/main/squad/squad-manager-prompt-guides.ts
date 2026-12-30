// The card blocks the Squad manager is taught to write, by example.
import { SQUAD_BOT_ACTION_FENCE } from '../../shared/bots/squad-bot-action'
import { SQUAD_MEMORY_FENCE } from '../../shared/bots/squad-memory-note'
import { SQUAD_PROPOSAL_FENCE } from '../../shared/bots/squad-proposal'

export const BOT_ACTION_BLOCK_GUIDE = `\`\`\`${SQUAD_BOT_ACTION_FENCE}
{
  "version": 1,
  "actionId": "bot-1",
  "summary": "一句话说明这次改什么",
  "operations": [
    {
      "action": "create",
      "bot": {
        "name": "数据分析",
        "purpose": "核对业务指标口径，找出异动原因并给出可执行的结论",
        "does": "写查询、核对数据、整理分析结论",
        "watches": "群里和指标、数据口径有关的消息",
        "reports": "在群里汇报结论、依据和还没确认的假设",
        "skills": ["status-brief"],
        "agent": "claude"
      }
    },
    {
      "action": "update",
      "botId": "后端",
      "agent": "codex",
      "model": null,
      "soul": "# 后端\\n\\n改好的完整 SOUL.md 全文",
      "addSkills": ["bug-reproduction"],
      "removeSkills": ["旧技能名"]
    },
    { "action": "delete", "botId": "旧测试" }
  ]
}
\`\`\``

/** How any group is named, by the manager's card or for one its owner left unnamed. */
export const GROUP_NAMING_RULES = [
  '- 群名要让人一眼看出这个群交付什么：写具体的对象和要做的事，如「订单导出」「结账页改版」「登录超时修复」。',
  '- 4-12 个汉字，或 2-5 个英文词；用 owner 说话的语言。',
  '- 不用放到哪个群都成立的词，如「开发群」「新需求」「测试」「功能开发」；也不要拿项目名、Bot 的名称或职能、日期、编号来凑。',
  '- 末尾不加「群」「小组」「任务」，不带引号、表情和标点。',
  '- 不能和已有的群重名；同一块内容再建群时，写出这次不同在哪，如「订单导出支持筛选」。'
]

export const PROPOSAL_BLOCK_GUIDE = `\`\`\`${SQUAD_PROPOSAL_FENCE}
{
  "version": 2,
  "proposalId": "team-1",
  "groupName": "结账页改版",
  "projectId": "项目名称",
  "summary": "一句话说明为什么这样组队",
  "request": "把结账页改成一页完成：地址、支付方式和确认放在一起，手机上也要好用。",
  "leadKey": "tl",
  "members": [
    {
      "kind": "existing",
      "key": "tl",
      "botId": "技术经理",
      "reason": "定改版方案，拆出开发和测试任务并分派"
    },
    {
      "kind": "existing",
      "key": "fe",
      "botId": "前端",
      "reason": "负责界面和交互，手机端的结账页也由它改"
    },
    {
      "kind": "existing",
      "key": "qa",
      "botId": "测试",
      "reason": "回归支付流程，并在各端验收"
    }
  ]
}
\`\`\`
上面是通常的写法：成员全是已有 Bot。要顺带换谁的引擎或模型，就在他那项里加 \`"agent": "codex", "model": "模型名称"\`，\`reason\` 里说明为什么用它。只有符合新建条件时，才在 \`members\` 里加这样一项，新 Bot 会随群一起建好，不用另出卡片：
\`{ "kind": "new", "key": "data", "reason": "最相近的后端只做接口，不会分析转化数据", "bot": { "name": "数据分析", "purpose": "核对结账转化指标，找出流失原因", "does": "写查询、核对数据、整理分析结论", "skills": ["status-brief"], "agent": "claude" } }\``

export const MEMORY_BLOCK_GUIDE = `\`\`\`${SQUAD_MEMORY_FENCE}
{ "remember": ["新建 Bot 默认用 Codex"], "forget": [] }
\`\`\``
