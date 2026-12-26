import { useState } from 'react'
import { ArrowUp, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { BotAgent } from '../../../../shared/bot-types'
import type { BotLaunch } from '../../../../shared/bots/bot-launch'
import { isImeOwnedKeyboardEvent } from '@/lib/text-input/ime/ime-composition-keyboard-event'
import type { NewTabAgentMenuModel } from '@/components/agent/launch-menu/new-tab-agent-menu-model'
import { BotAgentLaunchPicker, type BotAgentSetup } from './BotAgentLaunchPicker'

const EXAMPLES = ['新建一个数据分析 Bot', '各群进展怎么样？', '给结账页改版建个群']

export function SquadManagerComposer({
  disabled,
  sending,
  empty,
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
  /** Nothing was asked yet: examples show what to ask. */
  empty: boolean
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
      {empty ? (
        <div className="mx-auto flex max-w-3xl flex-wrap gap-1.5 pb-2">
          {EXAMPLES.map((example) => (
            <Button
              key={example}
              type="button"
              variant="outline"
              size="xs"
              disabled={blocked}
              onClick={() => onSend(example)}
            >
              {example}
            </Button>
          ))}
        </div>
      ) : null}

      <div className="mx-auto max-w-3xl">
        <div className="rounded-2xl border border-border bg-card px-3.5 pt-3 pb-2.5 shadow-xs transition-colors focus-within:border-primary/70">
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
            placeholder="说说要改哪个 Bot、想建什么群，或问问进展"
            className="scrollbar-sleek field-sizing-content max-h-60 min-h-11 w-full resize-none bg-transparent text-sm leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <div className="mt-1.5 flex min-w-0 items-center justify-between gap-1.5">
            {engine ? (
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
                  align="start"
                  disabled={sending || disabled || agentOptions.length === 0}
                  onChange={(setup) => onChangeAgentSetup(setup)}
                />
              </div>
            ) : (
              <span />
            )}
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
                aria-label="发送"
              >
                <ArrowUp />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
