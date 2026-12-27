<h1 align="center">迷你特战队（mini-squad）</h1>

<p align="center">
  面向本地多 CLI 编码引擎的多角色项目特战队协作桌面端
</p>

<p align="center">
  <img src="https://img.shields.io/badge/license-MIT-08C?style=flat" alt="License: MIT" />
  <img src="https://img.shields.io/badge/macOS%20%7C%20Windows%20%7C%20Linux-4493F8?style=flat-square" alt="Supported platforms: macOS, Windows, and Linux" />
</p>

---

## 核心特性

- **聚焦 5 大本地 CLI 编码引擎**：原生支持 **Claude Code**、**Codex**、**Antigravity**、**OpenCode / OpenCode API** 与 **Cursor**，全部运行在你自己的本机环境与凭证下，不依赖任何第三方云端中转或遥测服务。
- **「管家」帮你管 Bot、建群**：可以给它起名字、换头像。说一句要做什么，它从已有的 Bot 里按能力挑人，缺的新建，确认后拉起项目群组；也能直接让它新建、修改 Bot。各群组的进展和需要你处理的事集中显示在同一页。首次使用可一键添加产品经理、项目经理、技术经理、前端、后端、测试 6 个常用 Bot。
- **6 字段定向交接协议 + 管家把关**：群内采用点对点 `@角色名` 定向接力（禁止全群广播），强制以 6 字段结构化摘要（`目标 / 已完成 / 变更文件 / 待接力事项 / 约束与边界 / 验收标准`）交接上下文并自动渲染结构化交接卡片；同一件事自动交接满 12 次，或连续 3 次内容几乎一样时先停住，由管家自动判断：放行、改派给别的成员，或请你处理；管家最多放行 2 次（合计 36 次交接），判断不了时转给你点「继续执行」。
- **默认直连当前分支 + 自主临时 Worktree**：项目群组默认直接绑定当前项目目录与分支；当需要并行隔离或高风险重构时，Bot 可自主创建 `.squad/worktrees/<slug>` 临时 worktree，完成后在互斥锁保护下串行合并回目标分支并自动清理（冲突时自动 `merge --abort` 保留现场）。
- **深空曜石 Obsidian Atelier 与晨雾瓷白 Porcelain 双主题**：默认深空曜石暗色主题，精简无干扰群聊顶栏（仅展示 `# 群名` 与纯分支徽标）与右侧群主页视图。
- **完全本地优先**：无遥测上报、无强制自动更新、无官方云服务依赖；支持 Telegram 轻量自托管外部通道接入。

---

## 本地开发

前置要求：Node.js 24+、pnpm 10+。

```bash
# 安装依赖
pnpm install

# 前端与主进程 TypeScript 类型检查
pnpm tc:web && pnpm tc:node

# 启动 Electron 开发环境
pnpm dev
```

---

## 许可与致谢

本项目基于 [MIT License](LICENSE) 开源。底层桌面框架改造自上游开源项目，完整版权与第三方许可声明见 [LICENSE](LICENSE) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
