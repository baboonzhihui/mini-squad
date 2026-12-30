import { useEffect, useMemo, useRef, useState } from 'react'
import { PanelRight, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Sheet, SheetClose, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { useBots } from '@/lib/bot-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import type { SquadTemplatesConverted } from '../../../../shared/bots/squad-manager'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { NativeChatPaneFileDropSurface } from '../native-chat/attachments/intake/NativeChatPaneFileDropSurface'
import { useBotHostProjects } from './BotProjectPicker'
import { SquadManagerBotCard } from './SquadManagerBotCard'
import { SquadManagerChatTimeline } from './SquadManagerChatTimeline'
import { SquadManagerComposer } from './SquadManagerComposer'
import { SquadManagerIdentity } from './SquadManagerIdentity'
import { SquadManagerProposalCard } from './SquadManagerProposalCard'
import { SquadManagerStatusPanel } from './SquadManagerStatusPanel'
import { useSquadGroupViews } from './squad-group-views'
import type { SquadCards } from './squad-manager-messages'
import { useSquadManagerProfile } from './squad-manager-profile-store'
import { useBotAgentMenu } from './use-bot-agent-choices'
import { useSquadManagerBotAction } from './use-squad-manager-bot-action'
import { useSquadManagerChat } from './use-squad-manager-chat'
import { useSquadManagerProposal } from './use-squad-manager-proposal'

const CONVERSION_SEEN_KEY = 'mini-squad:squad-manager:templates-converted-seen'

/** Said once: the role templates of earlier releases are bots now. */
function ConversionNotice({
  converted
}: {
  converted: SquadTemplatesConverted
}): React.JSX.Element | null {
  const [seen, setSeen] = useState(
    () => localStorage.getItem(CONVERSION_SEEN_KEY) === String(converted.at)
  )
  if (seen) {
    return null
  }
  const { created, kept } = converted
  return (
    <div className="flex shrink-0 items-start gap-3 border-b border-border bg-secondary px-5 py-2.5 text-xs">
      <div className="min-w-0 flex-1 space-y-0.5">
        <p>角色模板已经去掉，以后直接用 Bot。</p>
        {created.length > 0 ? (
          <p className="text-muted-foreground">已转成 Bot：{created.join('、')}</p>
        ) : null}
        {kept.length > 0 ? (
          <p className="text-muted-foreground">
            这些模板你改过，但已有对应的 Bot，保留了 Bot 现在的内容：{kept.join('、')}
          </p>
        ) : null}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        onClick={() => {
          localStorage.setItem(CONVERSION_SEEN_KEY, String(converted.at))
          setSeen(true)
        }}
      >
        知道了
      </Button>
    </div>
  )
}

export default function SquadManagerPage(): React.JSX.Element {
  const bots = useBots()
  const localBots = useMemo(
    () => bots.filter((bot) => bot.hostId === LOCAL_EXECUTION_HOST_ID),
    [bots]
  )
  const groups = useBotGroups()
  const views = useSquadGroupViews()
  const needsCount = views.reduce((sum, view) => sum + view.needs.length, 0)
  const projects = useBotHostProjects(LOCAL_EXECUTION_HOST_ID)
  const projectIds = useMemo(() => new Set(projects.map((project) => project.id)), [projects])
  const [statusOpen, setStatusOpen] = useState(false)
  const { name: managerName } = useSquadManagerProfile()

  const showCards = (cards: SquadCards): void => {
    proposal.show(cards.proposal ?? null)
    botAction.show(cards.botAction ?? null)
  }
  const chat = useSquadManagerChat({ onCards: (cards) => showCards(cards) })
  const proposal = useSquadManagerProposal(localBots, projectIds, chat.settleCard)
  const botAction = useSquadManagerBotAction(localBots, chat.settleCard)
  const applying = proposal.applying || botAction.applying

  const timelineRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const timeline = timelineRef.current
    if (timeline) {
      timeline.scrollTop = timeline.scrollHeight
    }
  }, [
    chat.messages,
    chat.streamingText,
    chat.sending,
    chat.sendError,
    proposal.proposal?.proposalId,
    botAction.action?.actionId
  ])

  const agentMenu = useBotAgentMenu(
    LOCAL_EXECUTION_HOST_ID,
    chat.unavailable === null,
    chat.engine ?? undefined
  )
  const agents = chat.status?.agents.length ? chat.status.agents : agentMenu.choices
  const ready = !chat.booting && !chat.initError

  return (
    <div className="@container/manager flex min-h-0 flex-1 overflow-hidden">
      {/* Files dropped anywhere on the conversation go to its input box. */}
      <NativeChatPaneFileDropSurface className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center gap-2.5 border-b border-border px-5 py-3">
          <SquadManagerIdentity />
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="@4xl/manager:hidden"
            onClick={() => setStatusOpen(true)}
          >
            <PanelRight />
            群组状态
            {needsCount > 0 ? <Badge>{needsCount}</Badge> : null}
          </Button>
        </header>
        {chat.status?.templatesConverted ? (
          <ConversionNotice converted={chat.status.templatesConverted} />
        ) : null}
        {chat.unavailable !== null ? (
          <div
            role="alert"
            className="flex shrink-0 items-center gap-3 border-b border-status-warning-border bg-status-warning-background px-5 py-2.5 text-xs"
          >
            <span className="min-w-0 flex-1 break-words">
              {chat.unavailable || '现在没有可用的 AI 引擎。'}
              {managerName}暂时不能回答，群组状态照常可看。
            </span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={chat.booting}
              onClick={() => void chat.loadSession()}
            >
              重新检测
            </Button>
          </div>
        ) : null}
        <SquadManagerChatTimeline timelineRef={timelineRef} chat={chat} applying={applying}>
          {ready && botAction.action ? (
            <SquadManagerBotCard
              action={botAction.action}
              bots={localBots}
              groups={groups}
              card={botAction}
              sending={chat.sending}
            />
          ) : null}
          {ready && proposal.proposal ? (
            <SquadManagerProposalCard
              key={proposal.proposal.proposalId}
              proposal={proposal.proposal}
              bots={localBots}
              groups={groups}
              card={proposal}
              sending={chat.sending}
            />
          ) : null}
        </SquadManagerChatTimeline>
        <SquadManagerComposer
          disabled={applying || Boolean(chat.initError) || chat.unavailable !== null}
          sending={chat.sending || chat.early !== null}
          empty={!chat.early && !chat.messages.some((message) => message.role === 'user')}
          bots={localBots}
          engine={chat.engine}
          launch={chat.launch}
          sessionId={chat.status?.sessionId ?? null}
          folderWorkspaceId={chat.status?.folderWorkspaceId ?? undefined}
          agentMenuModel={agentMenu.model}
          agentOptions={
            chat.engine && !agents.includes(chat.engine) ? [...agents, chat.engine] : agents
          }
          onSend={chat.sendText}
          onCancel={chat.cancelSending}
          onChangeAgentSetup={chat.setAgentSetup}
        />
      </NativeChatPaneFileDropSurface>
      <aside
        aria-label="群组状态"
        className="hidden w-80 shrink-0 flex-col border-l border-border bg-worktree-sidebar @4xl/manager:flex @6xl/manager:w-96"
      >
        <SquadManagerStatusPanel views={views} />
      </aside>
      <Sheet open={statusOpen} onOpenChange={setStatusOpen}>
        {/* Its own header, below the window's buttons: the sheet's close would sit under theirs. */}
        <SheetContent side="right" showCloseButton={false} aria-describedby={undefined}>
          <div className="h-[var(--window-controls-height,0px)] shrink-0" />
          <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-2">
            <SheetTitle>群组状态</SheetTitle>
            <SheetClose asChild>
              <Button type="button" variant="ghost" size="icon-sm" aria-label="关闭">
                <X />
              </Button>
            </SheetClose>
          </div>
          <SquadManagerStatusPanel views={views} />
        </SheetContent>
      </Sheet>
    </div>
  )
}
