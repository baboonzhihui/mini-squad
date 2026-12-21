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
      "handle": "PM",
      "purpose": "负责需求拆解、验收标准与里程碑推进",
      "watches": "项目群内与需求、验收相关的消息",
      "does": "拆解任务并按 6 字段协议点对点交接",
      "reports": "向用户汇总进展与阻塞项",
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

export const ROLE_ACTION_BLOCK_GUIDE = `\`\`\`${SQUAD_ROLE_ACTION_FENCE}
{
  "version": 1,
  "actionId": "role-2026-001",
  "summary": "新建自定义角色「项目经理」，负责排期统筹、跨角色同步与风险跟踪",
  "operations": [
    {
      "action": "upsert",
      "role": {
        "id": "project-manager",
        "source": "custom",
        "name": "项目经理",
        "handle": "项目经理",
        "purpose": "负责项目排期、里程碑统筹、跨角色进度同步与风险跟踪",
        "watches": "项目群内与排期、依赖、阻塞和交付节点相关的消息",
        "does": "拆解阶段里程碑、协调前后端与测试排期、跟踪阻塞并推进闭环",
        "reports": "向 owner 汇总项目进度、关键风险与待决策事项",
        "skills": ["status-brief"],
        "defaultAgent": "claude"
      }
    }
  ]
}
\`\`\`

删除自定义角色示例：
\`\`\`${SQUAD_ROLE_ACTION_FENCE}
{
  "version": 1,
  "actionId": "role-del-001",
  "summary": "删除自定义角色「项目经理」",
  "operations": [
    {
      "action": "delete",
      "roleId": "project-manager"
    }
  ]
}
\`\`\``
