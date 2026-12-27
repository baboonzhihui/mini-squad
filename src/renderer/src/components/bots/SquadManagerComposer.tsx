import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import type { NewTabAgentMenuModel } from '@/components/agent/launch-menu/new-tab-agent-menu-model'
import { botRefKey } from '@/lib/bot-hosts'
import type { Bot, BotAgent } from '../../../../shared/bot-types'
import type { BotLaunch } from '../../../../shared/bots/bot-launch'
import type { SquadManagerImage } from '../../../../shared/bots/squad-manager'
import { FLOATING_TERMINAL_WORKTREE_ID } from '../../../../shared/workspace/identity/floating-workspace-id'
import { basename } from '@/lib/path'
import { NativeChatComposer } from '../native-chat/composer/NativeChatComposer'
import type { NativeChatComposerNotice } from '../native-chat/composer/controls/native-chat-composer-notice'
import type { NativeChatComposerRoom } from '../native-chat/composer/native-chat-composer-types'
import type { NativeChatStructuredComposerTransport } from '../native-chat/composer/submit/native-chat-structured-composer-transport'
import { BotAvatar } from './BotAvatar'
import type { BotAgentSetup } from './BotAgentLaunchPicker'
import { SquadManagerEnginePicker } from './SquadManagerEnginePicker'

const EXAMPLES = ['新建一个数据分析 Bot', '各群进展怎么样？', '给结账页改版建个群']
/** Owns the unsent draft and its attachments, so leaving the page keeps them. */
const COMPOSER_KEY = 'squad-manager'

const BUSY = '正在回答，按 Esc 可以停止'

const NO_OPTIONS: NativeChatStructuredComposerTransport['optionsSurface'] = {
  getSnapshot: () => [],
  subscribe: () => () => {},
  setOption: async () => ({ snapshot: [] }),
  invokeAction: async () => ({ snapshot: [] })
}

export function SquadManagerComposer({
  disabled,
  sending,
  empty,
  bots,
  engine,
  launch,
  sessionId,
  folderWorkspaceId,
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
  /** The bots `@` can name. */
  bots: readonly Bot[]
  engine: BotAgent | null
  launch?: BotLaunch
  sessionId: string | null
  folderWorkspaceId?: string
  agentMenuModel: NewTabAgentMenuModel
  agentOptions: readonly BotAgent[]
  onSend: (text: string, images?: readonly SquadManagerImage[]) => boolean
  onCancel: () => void
  onChangeAgentSetup: (setup: BotAgentSetup) => void
}): React.JSX.Element {
  const [error, setError] = useState<string | null>(null)
  const blocked = disabled || sending
  const room: NativeChatComposerRoom = useMemo(
    () => ({
      placeholder: '说说要改哪个 Bot、想建什么群，或问问进展',
      mentions: bots.map((bot) => ({
        name: bot.name,
        recentKey: botRefKey(bot),
        icon: <BotAvatar bot={bot} className="size-5 shrink-0" />
      })),
      model: engine ? (
        <SquadManagerEnginePicker
          engine={engine}
          launch={launch}
          folderWorkspaceId={folderWorkspaceId}
          menuModel={agentMenuModel}
          choices={agentOptions.length > 0 ? agentOptions : [engine]}
          disabled={blocked || agentOptions.length === 0}
          onChange={onChangeAgentSetup}
        />
      ) : (
        <span />
      )
    }),
    [
      bots,
      engine,
      launch,
      folderWorkspaceId,
      agentMenuModel,
      agentOptions,
      blocked,
      onChangeAgentSetup
    ]
  )
  const transport: NativeChatStructuredComposerTransport = {
    runtime: 'local',
    runtimeEnvironmentId: null,
    sessionId: sessionId ?? COMPOSER_KEY,
    // Its own folder comes with its first answer; until then files still need a host to land on.
    worktreeId: FLOATING_TERMINAL_WORKTREE_ID,
    capturePresentation: () => () => true,
    acceptsImages: true,
    optionsSurface: NO_OPTIONS,
    optionSnapshot: [],
    sessionCommands: [],
    sendOut: sending,
    ...(sending ? { sendBlockedReason: BUSY } : {}),
    send: (text, attachments) =>
      onSend(
        text,
        attachments.map(({ path }) => ({ path, name: basename(path) }))
      ),
    // The manager takes words, not the engine's own commands.
    dispatchCommand: async () => ({ handled: false, accepted: false, error: null }),
    // Send says why it waits, so Enter during an answer adds no error.
    onError: (message) => setError(message === BUSY ? null : message)
  }

  const notices: NativeChatComposerNotice[] = error
    ? [
        {
          key: 'squad-manager-error',
          kind: 'error',
          text: error,
          onDismiss: () => setError(null)
        }
      ]
    : []

  return (
    // The page's own backdrop shows through; the box lines up with the conversation above it.
    <div className="shrink-0 px-1 [--chat-content-max-width:48rem] [--chat-pane:transparent]">
      {empty ? (
        <div className="px-4">
          <div className="mx-auto flex max-w-3xl flex-wrap gap-1.5">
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
        </div>
      ) : null}
      <NativeChatComposer
        terminalTabId={COMPOSER_KEY}
        paneKey={COMPOSER_KEY}
        draftScopeKey={COMPOSER_KEY}
        targetPtyId={null}
        agent={engine ?? 'claude'}
        structuredTransport={transport}
        room={room}
        canSend={!disabled}
        isWorking={sending}
        onStop={onCancel}
        notices={notices}
      />
    </div>
  )
}
