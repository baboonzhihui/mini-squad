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

export const PROPOSAL_BLOCK_GUIDE = `\`\`\`${SQUAD_PROPOSAL_FENCE}
{
  "version": 2,
  "proposalId": "team-1",
  "groupName": "结账页",
  "projectId": "项目名称",
  "summary": "一句话说明为什么这样组队",
  "leadKey": "fe",
  "members": [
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
上面是通常的写法：成员全是已有 Bot。只有符合新建条件时，才在 \`members\` 里加这样一项，新 Bot 会随群一起建好，不用另出卡片：
\`{ "kind": "new", "key": "data", "reason": "最相近的后端只做接口，不会分析转化数据", "bot": { "name": "数据分析", "purpose": "核对结账转化指标，找出流失原因", "does": "写查询、核对数据、整理分析结论", "skills": ["status-brief"], "agent": "claude" } }\``

export const MEMORY_BLOCK_GUIDE = `\`\`\`${SQUAD_MEMORY_FENCE}
{ "remember": ["新建 Bot 默认用 Codex"], "forget": [] }
\`\`\``
