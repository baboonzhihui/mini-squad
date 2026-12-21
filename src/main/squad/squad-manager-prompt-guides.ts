// Structured JSON block examples embedded in the Squad manager system prompt.
import { SQUAD_PROPOSAL_FENCE } from '../../shared/bots/squad-proposal'
import { SQUAD_ROLE_ACTION_FENCE } from '../../shared/bots/squad-role-action'

export const PROPOSAL_BLOCK_GUIDE = `\`\`\`${SQUAD_PROPOSAL_FENCE}
{
  "version": 1,
  "proposalId": "team-2026-001",
  "groupName": "结账页改版项目群",
  "projectId": "必须来自上下文中的 projectId",
  "groupDescription": "可选：群组目标说明",
  "managerSummary": "可选：给用户看的一段方案摘要",
  "members": [
    {
      "key": "pm",
      "roleId": "squad-pm",
      "name": "产品经理",
      "handle": "产品经理",
      "purpose": "负责需求分析、PRD、验收标准与产品验收",
      "watches": "项目群内与需求、验收相关的消息",
      "does": "编写 PRD、明确业务规则与验收标准并完成产品验收",
      "reports": "向用户汇报需求范围、变更与产品验收结论",
      "skills": ["spec-format", "status-brief"],
      "agent": "claude",
      "mascot": "B1",
      "selected": true,
      "staffing": { "mode": "reuse", "botId": "必须来自上下文中真实存在的 botId" }
    },
    {
      "key": "data",
      "roleId": "data-engineer",
      "name": "数据工程师",
      "handle": "数据",
      "purpose": "负责数据管道、指标口径与数据质量",
      "does": "设计并维护数据同步与校验任务",
      "skills": ["data-quality"],
      "agent": "codex",
      "selected": true,
      "staffing": { "mode": "new" },
      "customRole": {
        "id": "data-engineer",
        "source": "custom",
        "name": "数据工程师",
        "handle": "数据",
        "purpose": "负责数据管道、指标口径与数据质量",
        "skills": ["data-quality"],
        "defaultAgent": "codex"
      },
      "saveRoleToLibrary": true
    }
  ]
}
\`\`\``

export const ROLE_ACTION_BLOCK_GUIDE = `修改内置角色示例（保留固定 id，source 必须为 builtin）：
\`\`\`${SQUAD_ROLE_ACTION_FENCE}
{
  "version": 1,
  "actionId": "role-2026-001",
  "summary": "调整产品经理职责：聚焦需求定义与产品验收",
  "operations": [
    {
      "action": "upsert",
      "role": {
        "id": "squad-pm",
        "source": "builtin",
        "name": "产品经理",
        "handle": "产品经理",
        "purpose": "负责需求分析、产品规划、PRD、优先级与产品验收",
        "watches": "项目群内与需求、产品决策和验收相关的消息",
        "does": "编写 PRD、明确业务规则与验收标准并组织产品验收",
        "reports": "向 owner 汇报需求范围、变更与产品验收结论",
        "skills": ["spec-format", "status-brief"],
        "defaultAgent": "claude"
      }
    }
  ]
}
\`\`\`

新建自定义角色示例：
\`\`\`${SQUAD_ROLE_ACTION_FENCE}
{
  "version": 1,
  "actionId": "role-2026-002",
  "summary": "新建自定义角色「数据分析师」",
  "operations": [
    {
      "action": "upsert",
      "role": {
        "id": "data-analyst",
        "source": "custom",
        "name": "数据分析师",
        "handle": "数据分析",
        "purpose": "负责业务指标分析、数据口径核对与洞察输出",
        "watches": "项目群内与指标异动、数据口径和分析请求相关的消息",
        "does": "分析业务指标、核对数据口径并输出可执行洞察",
        "reports": "向 owner 汇报分析结论、风险与待验证假设",
        "skills": ["status-brief"],
        "defaultAgent": "claude",
        "defaultModel": "可选：仅作为新建 Bot 的默认模型"
      }
    }
  ]
}
\`\`\`

删除自定义角色示例（内置角色不能删除，只能恢复默认）：
\`\`\`${SQUAD_ROLE_ACTION_FENCE}
{
  "version": 1,
  "actionId": "role-del-001",
  "summary": "删除自定义角色「数据分析师」",
  "operations": [
    {
      "action": "delete",
      "roleId": "data-analyst"
    }
  ]
}
\`\`\``
