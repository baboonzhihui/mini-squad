// The settings view's root: the bot's card, then Agent, Project, Schedule, Soul and memory, Access and Notifications, then Delete.
import { useContext } from 'react'
import {
  Activity,
  BookOpen,
  Bot as BotIcon,
  Brain,
  Moon,
  Shield,
  Smile,
  Trash2,
  Wrench
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { useBotPermissionRowValue } from '../../settings/bots/BotGeneralSettings'
import { tidyUpSupported, type Bot } from '../../../../../shared/bot-types'
import { botTidyUp } from '../../../../../shared/bots/bot-tidy-up'
import type { BotUpdateParams } from '../../../../../shared/rpc-contract/bots-params'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import type { BotHome } from '../../settings/bots/bot-home-files'
import { useBotMemoryTopicCount } from '../../settings/bots/use-bot-memory-topics'
import { botSkillSourceNames, useBotOwnSkills } from '../../settings/bots/use-bot-skill-projects'
import { useBotPictureSetting } from '../../settings/bots/use-bot-picture-setting'
import { BotNameInlineEdit } from '../BotNameInlineEdit'
import { BotPictureButton } from '../BotPictureButton'
import { useBotAgentDisabled } from '../use-bot-agent-choices'
import { botAgentLabel } from '../bot-presentation'
import { countValue, memoryValue, tidyUpValue } from '../bot-settings-row-states'
import { useBotTools } from '../bot-tool-checks'
import { useDeleteBot } from '../use-delete-bot'
import { BotSharedFromLine } from './BotSharedFromLine'
import { useBotComputerName } from './BotComputerPage'
import type { BotSettingsPage } from './bot-settings-place'
import { SettingsControlsOffContext, SettingsInsetGroup, SettingsInsetRow } from './BotSettingsRows'
import { BotProjectBindingGroup } from './BotProjectBindingGroup'

type Update = (updates: BotUpdateParams['updates']) => Promise<Bot | null>

function BotSettingsSwitch(props: React.ComponentProps<typeof Switch>): React.JSX.Element {
  // Extend the pointer target into the row padding around the compact track.
  return <Switch {...props} size="compact" className="after:absolute after:-inset-2" />
}

function ScheduleGroup({
  bot,
  update,
  open
}: {
  bot: Bot
  update: Update
  open: (page: BotSettingsPage) => void
}): React.JSX.Element {
  const t = useTranslate()
  const tidyUp = botTidyUp(bot)
  const tidyUpTitle = t('settings.bots.tidyUp.title', 'Memory upkeep')
  return (
    <SettingsInsetGroup title={t('bots.settingsView.schedule', 'Schedule')}>
      <SettingsInsetRow
        icon={<Moon />}
        title={tidyUpTitle}
        value={tidyUpValue(tidyUp)}
        page="tidy-up"
        onOpen={() => open('tidy-up')}
        end={
          <BotSettingsSwitch
            checked={tidyUp.on}
            aria-label={tidyUpTitle}
            onCheckedChange={() => void update({ tidyUp: { on: !tidyUp.on } })}
          />
        }
      />
    </SettingsInsetGroup>
  )
}

function SoulAndMemoryGroup({
  home,
  open
}: {
  home: BotHome
  open: (page: BotSettingsPage) => void
}): React.JSX.Element {
  const t = useTranslate()
  const topicFiles = useBotMemoryTopicCount(home)
  return (
    <SettingsInsetGroup title={t('bots.settingsView.soulAndMemory', 'Soul and memory')}>
      <SettingsInsetRow
        icon={<Smile />}
        title={t('settings.bots.soul', 'Soul')}
        page="soul"
        onOpen={() => open('soul')}
      />
      <SettingsInsetRow
        icon={<Brain />}
        title={t('settings.bots.memory', 'Memory')}
        value={memoryValue(topicFiles)}
        page="memory"
        onOpen={() => open('memory')}
      />
    </SettingsInsetGroup>
  )
}

function AccessGroup({
  bot,
  open
}: {
  bot: Bot
  open: (page: BotSettingsPage) => void
}): React.JSX.Element {
  const t = useTranslate()
  const { view } = useBotTools(bot, 'finished')
  const repos = useAppStore((state) => state.repos)
  const own = useBotOwnSkills(bot)
  const skills = countValue(
    botSkillSourceNames(
      own,
      (bot.skillProjects ?? []).flatMap(
        (id) => repos.find((repo) => repo.id === id)?.displayName ?? []
      )
    ).length
  )
  return (
    <SettingsInsetGroup title={t('bots.settingsView.access', 'Access')}>
      <SettingsInsetRow
        icon={<Wrench />}
        title={t('settings.bots.tools.title', 'Tools')}
        value={
          view.status === 'ready'
            ? countValue(view.tools.own.length + view.tools.inherited.length)
            : null
        }
        page="tools"
        onOpen={() => open('tools')}
      />
      <SettingsInsetRow
        icon={<BookOpen />}
        title={t('settings.bots.skills.title', 'Skills')}
        value={skills}
        page="skills"
        onOpen={() => open('skills')}
      />
    </SettingsInsetGroup>
  )
}

function NotificationsGroup({ bot }: { bot: Bot }): React.JSX.Element {
  const t = useTranslate()
  const workspaceId = folderWorkspaceKey(bot.folderWorkspaceId)
  const notificationsMuted = useAppStore(
    (s) => s.notificationsMutedByWorktree?.[workspaceId] === true
  )
  const toggleWorktreeNotificationsMuted = useAppStore((s) => s.toggleWorktreeNotificationsMuted)
  const muteLabel = t('settings.bots.muteNotifications', 'Mute notifications')
  return (
    <SettingsInsetGroup title={t('settings.bots.notifications', 'Notifications')}>
      <SettingsInsetRow
        title={muteLabel}
        detail={t(
          'settings.bots.muteNotificationsDescription',
          'Stop sending system notifications. Unread indicators still appear.'
        )}
        wrapDetail
        end={
          <BotSettingsSwitch
            checked={notificationsMuted}
            aria-label={muteLabel}
            onCheckedChange={() => toggleWorktreeNotificationsMuted(workspaceId)}
          />
        }
      />
    </SettingsInsetGroup>
  )
}

export function BotSettingsRoot({
  bot,
  home,
  update,
  open,
  onDeleted
}: {
  bot: Bot
  home: BotHome | null
  update: Update
  open: (page: BotSettingsPage) => void
  onDeleted: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const computer = useBotComputerName(bot)
  const agentDisabled = useBotAgentDisabled(bot)
  const permissionValue = useBotPermissionRowValue(bot, computer)
  const deleteBot = useDeleteBot(bot)
  const controlsOff = useContext(SettingsControlsOffContext)
  const picture = useBotPictureSetting(bot, update)
  return (
    <>
      <div className="rounded-[10px] bg-foreground/[0.035] p-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <fieldset disabled={controlsOff} className="contents">
            <BotPictureButton
              bot={bot}
              picture={picture}
              avatarClassName="size-8 rounded-lg text-sm"
              className="rounded-lg"
            />
          </fieldset>
          <div className="min-w-0 flex-1">
            <fieldset disabled={controlsOff} className="contents">
              <BotNameInlineEdit
                bot={bot}
                update={update}
                className="text-sm font-semibold leading-5"
              />
            </fieldset>
            <BotSharedFromLine bot={bot} />
          </div>
        </div>
      </div>
      <SettingsInsetGroup title={t('settings.bots.agent', 'Agent')}>
        <SettingsInsetRow
          icon={<BotIcon />}
          title={t('settings.bots.agent', 'Agent')}
          value={
            agentDisabled
              ? `${botAgentLabel(bot.agent)} (${t('bots.groups.panel.agentDisabled', 'Not installed')})`
              : botAgentLabel(bot.agent)
          }
          page="agent"
          onOpen={() => open('agent')}
        />
        <SettingsInsetRow
          icon={<Shield />}
          title={t('settings.bots.permissions', 'Permissions')}
          value={permissionValue}
          page="permissions"
          onOpen={() => open('permissions')}
        />
        <SettingsInsetRow
          icon={<Activity />}
          title={t('settings.bots.active', 'Active')}
          end={
            <BotSettingsSwitch
              checked={!bot.paused}
              aria-label={t('settings.bots.active', 'Active')}
              onCheckedChange={() => void update({ paused: !bot.paused })}
            />
          }
        />
      </SettingsInsetGroup>
      <BotProjectBindingGroup bot={bot} update={update} />
      {tidyUpSupported(bot.agent) ? <ScheduleGroup bot={bot} update={update} open={open} /> : null}
      {home ? <SoulAndMemoryGroup home={home} open={open} /> : null}
      <AccessGroup bot={bot} open={open} />
      <NotificationsGroup bot={bot} />
      <div>
        <Button
          variant="ghost-destructive"
          size="sm"
          disabled={controlsOff}
          onClick={() => void deleteBot().then((deleted) => deleted && onDeleted())}
        >
          <Trash2 />
          {t('bots.settingsView.deleteBot', 'Delete bot…')}
        </Button>
      </div>
    </>
  )
}
