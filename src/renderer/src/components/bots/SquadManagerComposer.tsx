import React, { useState } from 'react'
import { ArrowUp, Folder, GitBranch, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { BotAgent } from '../../../../shared/bot-types'
import type { BotLaunch } from '../../../../shared/bots/bot-launch'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import type { NewTabAgentMenuModel } from '@/components/agent/launch-menu/new-tab-agent-menu-model'
import { BotAgentLaunchPicker, type BotAgentSetup } from './BotAgentLaunchPicker'
import { SQUAD_QUICK_EXAMPLES } from './squad-manager-model'

export function SquadManagerComposer({
  disabled,
  sending,
  fallbackMode,
  engine,
  launch,
  worktreeId,
  agentMenuModel,
  agentOptions,
  onSend,
  onCancel,
  onChangeAgentSetup
}: {
  disabled: boolean
  sending: boolean
  fallbackMode: boolean
  engine: BotAgent | null
  launch?: BotLaunch
  worktreeId?: string
  agentMenuModel: NewTabAgentMenuModel
  agentOptions: readonly BotAgent[]
  onSend: (text: string) => boolean
  onCancel: () => void
  onChangeAgentSetup: (setup: BotAgentSetup) => void
}): React.JSX.Element {
  const [input, setInput] = useState('')
  const blocked = disabled || sending
  const canSend = Boolean(input.trim()) && !blocked

  const submit = (): void => {
    const text = input.trim()
    if (!text || blocked) {
      return
    }
    if (onSend(text)) {
      setInput('')
    }
  }

  return (
    <div className="shrink-0 px-5 pt-2 pb-3.5">
      <div className="mx-auto flex max-w-4xl flex-wrap gap-1.5 pb-2">
        {SQUAD_QUICK_EXAMPLES.map((example) => (
          <button
            key={example.label}
            type="button"
            disabled={blocked}
            onClick={() => onSend(example.prompt)}
            className="rounded-lg border border-border/70 bg-secondary/70 px-2.5 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
          >
            {example.label}
          </button>
        ))}
      </div>

      <div className="mx-auto max-w-4xl">
        <div className="rounded-2xl border border-border bg-card px-3.5 pt-3 pb-2.5 shadow-sm transition-colors focus-within:border-primary/70">
          <textarea
            rows={2}
            maxLength={8000}
            value={input}
            disabled={disabled}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !isImeOwnedKeyboardEvent(event)) {
                event.preventDefault()
                submit()
              }
            }}
            placeholder={
              fallbackMode
                ? '关键词降级模式：描述项目和人手需求（例如：需要 PM、前端、后端和测试），生成可编辑示例方案…'
                : '告诉管理员想新建/修改的角色模板，或描述项目目标与人手需求；确认卡片后才会保存或建群…'
            }
            className="scrollbar-sleek max-h-32 w-full resize-none bg-transparent text-[13px] leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Folder className="size-3" />
                全局管理员 · 完整权限
              </span>
              {fallbackMode ? (
                <span className="text-status-warning-foreground">关键词降级模式</span>
              ) : null}
              <span className="inline-flex items-center gap-1">
                <GitBranch className="size-3" />
                会话自动保存
              </span>
            </div>
            <div className="flex min-w-0 items-center gap-1.5">
              {!fallbackMode && engine ? (
                <div className="min-w-0 max-w-72">
                  <BotAgentLaunchPicker
                    model={agentMenuModel}
                    choices={agentOptions.length > 0 ? agentOptions : [engine]}
                    value={{ agent: engine, ...(launch ? { launch } : {}) }}
                    worktreeId={worktreeId}
                    withPermission={false}
                    showChatDefaultHint={false}
                    variant="switcher"
                    inline
                    align="end"
                    disabled={sending || disabled || agentOptions.length === 0}
                    onChange={(setup) => onChangeAgentSetup(setup)}
                  />
                </div>
              ) : null}
              {sending ? (
                <Button
                  type="button"
                  variant="composer-primary"
                  size="icon-sm"
                  onClick={onCancel}
                  aria-label="停止生成"
                >
                  <Square />
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="composer-primary"
                  size="icon-sm"
                  disabled={!canSend}
                  onClick={submit}
                  aria-label="发送建队需求"
                >
                  <ArrowUp />
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
