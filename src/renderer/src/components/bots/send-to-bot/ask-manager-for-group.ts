// "Make a group for this issue…": the manager's message box gets the link, for its owner to add to and
// send. The manager answers with a card; no group is made before that card is confirmed.
import { useAppStore } from '@/store'
import { getProjectHostIds } from '../../../../../shared/project/catalog/project-compatibility-host-merge'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { squadSourceUrl } from '../../../../../shared/bots/squad-source-link'
import {
  appendToNativeChatComposerDraft,
  readNativeChatComposerDraft
} from '../../native-chat/drafts/native-chat-composer-draft-store'
import { SQUAD_MANAGER_COMPOSER_KEY } from '../squad-manager-composer-key'
import type { BotTask } from './send-task-to-bot-open'

const TITLE_MAX = 200

/** The title on one line, so words from GitHub can't pass for a line of the owner's. */
function quotedTitle(title: string): string {
  const line = title
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .replace(/[「」]/gu, '')
    .trim()
  return `「${line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX)}…` : line}」`
}

/** The project's name as the manager knows it; none when this computer doesn't have it. */
function localProjectName(repoId: string): string | null {
  const { projects, projectHostSetups, repos } = useAppStore.getState()
  const projectId = projectHostSetups.find((setup) => setup.repoId === repoId)?.projectId
  const project = projects.find(
    (entry) => entry.id === projectId || entry.sourceRepoIds.includes(repoId)
  )
  return project &&
    getProjectHostIds(project, projectHostSetups, repos).has(LOCAL_EXECUTION_HOST_ID)
    ? project.displayName
    : null
}

export function askManagerForGroup(task: BotTask, repoId: string): void {
  const url = squadSourceUrl(task.url)
  if (url && !readNativeChatComposerDraft(SQUAD_MANAGER_COMPOSER_KEY).text.includes(url)) {
    const project = localProjectName(repoId)
    appendToNativeChatComposerDraft(SQUAD_MANAGER_COMPOSER_KEY, {
      text: [
        `用这个${task.type === 'pr' ? '拉取请求' : '议题'}建群${project ? `，项目是 ${project}` : ''}：`,
        url,
        `标题：${quotedTitle(task.title)}`,
        '补充要求：'
      ].join('\n')
    })
  }
  useAppStore.getState().openSquadManagerPage()
}
