# 群里的长检查

群副本合并前只跑与本群改动有关的检查。使用项目规定的检查命令和范围参数。若项目没有规定检查命令，直接跳过。

下表依据当前仓库的实现、测试和协议样本。支持后台的引擎将长检查的输出与退出状态写入 Git 忽略的文件，保存结果位置后结束这一轮。下一轮读取结果，文件不完整时重新跑。其他引擎用一次前台调用等到结束，超时设为工具允许的最长时间。

| 引擎        | 命令能否在本轮结束后继续 | 引擎会否自己叫醒                             | 群里的处理                 | 依据                                                                                                                                                                   |
| ----------- | ------------------------ | -------------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude      | 能                       | 能                                           | 先等引擎通知，Squad 补醒   | [Bot 唤醒能力](../../src/main/bots/bot-background-completion-wakeup.ts)、[后台跟进测试](../../src/main/external-conversations/claude-background-task-followup.test.ts) |
| Codex       | 能，需有存活进程证据     | 没有确认                                     | Squad 根据已登记的命令补醒 | [后台命令跟踪](../../src/main/codex/structured/background-work/codex-background-command-tracker.ts)                                                                    |
| Antigravity | 能                       | 能                                           | 先等引擎通知，Squad 补醒   | [Bot 唤醒能力](../../src/main/bots/bot-background-completion-wakeup.ts)、[后台任务测试](../../src/main/acp/timeline/acp-antigravity-background-tasks.test.ts)          |
| OpenCode    | 声明支持后台             | 声明支持响应式唤醒，未确认检查命令完成会触发 | 单次前台等待               | [引擎协议](../../src/main/acp/acp-dialects/opencode-dialect.ts)                                                                                                        |
| OpenCode 2  | 有后台 shell 记录        | 未确认检查命令完成会触发                     | 单次前台等待               | [后台 shell 测试](../../src/main/acp/timeline/acp-opencode-background-shells.test.ts)                                                                                  |
| Cursor      | 没有确认                 | 没有确认                                     | 单次前台等待               | [引擎协议](../../src/main/acp/acp-dialects/cursor-dialect.ts)                                                                                                          |
| Qwen Code   | 没有确认                 | 声明支持响应式唤醒                           | 当前不在 Bot 引擎列表      | [引擎协议](../../src/main/acp/acp-dialects/qwen-code-dialect.ts)                                                                                                       |
| CodeBuddy   | 没有确认                 | 声明支持响应式唤醒                           | 当前不在 Bot 引擎列表      | [引擎协议](../../src/main/acp/acp-dialects/codebuddy-dialect.ts)                                                                                                       |
| Grok        | 协议样本确认             | 样本记录了任务完成后的新轮次                 | 当前不在 Bot 引擎列表      | [后台命令样本](../../src/main/acp/fixtures/s6-background.jsonl)                                                                                                        |
| Kimi        | 没有确认                 | 后台任务结束会启动内部轮次                   | 当前不在 Bot 引擎列表      | [引擎协议](../../src/main/acp/acp-dialects/kimi-dialect.ts)                                                                                                            |

通用的现有后台忙碌计数只统计 Claude。群里的补醒依据本轮结束后仍存活的后台命令记录，其他引擎的后台工具能力分别判断。
