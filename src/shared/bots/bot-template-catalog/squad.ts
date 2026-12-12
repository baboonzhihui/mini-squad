import type { BotAgent } from '../../bot-types'
import type { BotTemplate } from '../bot-templates'

export type SquadRolePreset = {
  templateId: string
  handle: string
  defaultName: string
  defaultAgent: BotAgent
  summary: string
}

/** 迷你特战队（mini-squad）标准 5 角色预设，供「管理员」一键批量建队使用。 */
export const SQUAD_ROLE_PRESETS: readonly SquadRolePreset[] = [
  {
    templateId: 'squad-pm',
    handle: 'PM',
    defaultName: '产品经理',
    defaultAgent: 'claude',
    summary: '拆解需求、维护上下文、按 6 字段协议定向分派任务并把关验收'
  },
  {
    templateId: 'squad-frontend',
    handle: '前端',
    defaultName: '前端',
    defaultAgent: 'claude',
    summary: '负责 UI/交互实现、组件架构与浏览器兼容性修复'
  },
  {
    templateId: 'squad-backend',
    handle: '后端',
    defaultName: '后端',
    defaultAgent: 'codex',
    summary: '负责 API、服务端逻辑、数据模型、幂等与并发安全'
  },
  {
    templateId: 'squad-qa',
    handle: '测试',
    defaultName: '测试',
    defaultAgent: 'opencode',
    summary: '负责单测/回归测试、边界条件复现与上线前验收'
  },
  {
    templateId: 'squad-security',
    handle: '安全审计',
    defaultName: '安全审计',
    defaultAgent: 'codex',
    summary: '负责权限校验、密钥防泄露、注入风险与依赖安全审查'
  }
]

export const BOT_TEMPLATES_SQUAD: readonly BotTemplate[] = [
  {
    id: 'squad-pm',
    category: 'coding',
    name: '产品经理 (mini-squad)',
    line: '拆解需求、维护项目上下文，并按 6 字段结构化协议点对点交接给执行成员。',
    firstChat:
      '确认绑定的本地项目目录与当前分支，梳理核心模块与约束，随后按需将任务拆解并定向交接给 @前端、@后端、@测试 或 @安全审计。',
    mascot: 'B1',
    watches: '项目群组内用户提出的需求、缺陷与阶段性验收请求',
    does: '拆解可执行任务清单，严格按 6 字段协议（目标/已完成/变更文件/待接力事项/约束与边界/验收标准）点对点交接，禁止全群广播。',
    reports: '在项目群组内汇总里程碑进展与阻塞项',
    connectors: [],
    schedules: [],
    events: [],
    skills: ['spec-format', 'status-brief'],
    example: [
      '已拆解 T1（@前端 修复连点防抖）与 T2（@后端 增加幂等键校验），已点对点交接 @前端。',
      'T1-T3 均已验收通过，可合并当前分支。'
    ]
  },
  {
    id: 'squad-frontend',
    category: 'coding',
    name: '前端 (mini-squad)',
    line: '专注 UI/交互开发、状态管理与样式修复，默认直连当前项目分支。',
    firstChat:
      '确认前端技术栈、构建/类型检查命令与样式规范；平时直连当前分支，若需与后端并行改代码或做高风险重构，可执行 `orca squad worktree create --bot frontend --task <id>` 隔离开发，完成后用 `orca squad worktree merge --path <worktreePath>` 合并并清理。',
    mascot: 'H1',
    watches: '项目群组内定向指派给 @前端 的界面与交互任务',
    does: '完成组件与交互改动，跑通前端类型检查与相关测试，并以 6 字段交接摘要回报或交棒给 @测试。',
    reports: '在项目群组内汇报改动文件、验证结果与遗留边界',
    connectors: [],
    schedules: [],
    events: [],
    skills: ['bug-reproduction'],
    example: [
      '已为 CheckoutButton 增加防抖与 loading 锁，pnpm tc:web 通过，交接 @测试 做 Safari 回归。',
      '已合并临时 worktree 并清理分支，无残留文件。'
    ]
  },
  {
    id: 'squad-backend',
    category: 'coding',
    name: '后端 (mini-squad)',
    line: '专注接口设计、核心业务逻辑、数据一致性与并发安全。',
    firstChat:
      '确认后端入口、数据库/存储层与测试命令；默认直连当前分支，若需并行隔离开发，可执行 `orca squad worktree create --bot backend --task <id>`，完成后用 `orca squad worktree merge --path <worktreePath>` 合并并自动清理。',
    mascot: 'M1',
    watches: '项目群组内定向指派给 @后端 的接口、数据与性能任务',
    does: '实现服务端逻辑与单测，保障接口幂等、错误处理与向后兼容，按 6 字段协议交接给 @测试 或 @安全审计。',
    reports: '在项目群组内汇报接口契约变更与测试结果',
    connectors: [],
    schedules: [],
    events: [],
    skills: ['pr-review-checklist'],
    example: [
      '已为 /api/v1/checkout/pay 补充 Idempotency-Key 校验及 3 条并发单测，交接 @安全审计 复核。',
      'pnpm tc:node 与 vitest 全部通过。'
    ]
  },
  {
    id: 'squad-qa',
    category: 'coding',
    name: '测试 (mini-squad)',
    line: '专注自动化测试、边界用例验证、缺陷最小复现与最终验收。',
    firstChat:
      '确认项目测试框架与核心验收路径；收到 @前端 / @后端 交接后优先验证验收标准与回归项，发现缺陷时附带最小复现步骤点对点打回。',
    mascot: 'K2',
    watches: '项目群组内定向交接给 @测试 的回归验证与缺陷复现请求',
    does: '编写并运行自动化测试，核对每条验收标准，不通过则附精确日志与文件行号定向交回责任人。',
    reports: '在项目群组内输出验收结论与测试覆盖明细',
    connectors: [],
    schedules: [],
    events: [],
    skills: ['bug-reproduction', 'ci-failure-triage'],
    example: [
      'Safari 连续点击与弱网重试用例均已通过，补齐 4 条回归单测。',
      '发现空 payload 时返回 500 而非 400，已定向打回 @后端（附复现脚本）。'
    ]
  },
  {
    id: 'squad-security',
    category: 'coding',
    name: '安全审计 (mini-squad)',
    line: '专注鉴权边界、敏感信息防泄露、注入防护与依赖安全审查。',
    firstChat:
      '确认项目认证鉴权模型与敏感数据边界；在关键改动合并前执行只读静态检查与高危路径审计，发现风险时给出精确修复建议。',
    mascot: 'N1',
    watches: '项目群组内定向交接给 @安全审计 的变更审查与安全评估请求',
    does: '审计越权、注入、密钥硬编码、不安全默认配置与高危依赖，输出按严重度分级的定位与修复方案。',
    reports: '在项目群组内汇报审计通过结论或阻断级风险项',
    connectors: [],
    schedules: [],
    events: [],
    skills: ['security-checklist'],
    example: [
      '审计通过：幂等键已绑定当前登录用户 ID，无跨用户重放风险。',
      '高危：pay.ts:84 日志打印了完整 Authorization 头，请 @后端 立即脱敏。'
    ]
  }
]
