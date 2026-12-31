import type { ActivityBarItem } from './activity-bar-buttons'

type RightSidebarActivityVisibilityState = {
  isFolder: boolean
  isFolderWorkspace: boolean
  /** The workspace runs on an SSH host (directly or through its managed server) or a paired server. */
  hasRemoteHost: boolean
  /** The workspace is a bot's home, whose page keeps only its own panels. */
  isBot: boolean
  /** The workspace is a bot group's home: its own folder holds nothing, so Files and Changes show the code the group works in. */
  isGroupHome?: boolean
  /** What that code is; `none` for a group with no project. */
  groupCode?: 'none' | 'folder' | 'git'
  /** A real project workspace whose active tab is a group room: keep its project panels and add the group panel. */
  isProjectGroupRoom?: boolean
  /** The focused native chat has started orchestration workers, which the Activity panel lists. */
  hasChatWorkers?: boolean
}

export function getVisibleRightSidebarActivityItems(
  items: ActivityBarItem[],
  {
    isFolder,
    isFolderWorkspace,
    hasRemoteHost,
    isBot,
    isGroupHome = false,
    groupCode = 'none',
    isProjectGroupRoom = false,
    hasChatWorkers = false
  }: RightSidebarActivityVisibilityState
): ActivityBarItem[] {
  if (isGroupHome && !isProjectGroupRoom) {
    const shown = ['bot-activity', 'explorer', 'source-control'].slice(
      0,
      groupCode === 'git' ? 3 : groupCode === 'folder' ? 2 : 1
    )
    return shown.flatMap((id) => items.filter((item) => item.id === id))
  }
  if (isBot) {
    // A bot's own tabs lead; Files comes last.
    return [
      ...items.filter((item) => item.botOnly || item.botPageOnly),
      ...items.filter((item) => item.onBotPage)
    ]
  }
  return items.filter(
    (item) =>
      !item.botPageOnly &&
      (item.botOnly
        ? (isProjectGroupRoom && item.id === 'bot-activity') || hasChatWorkers
        : (!item.gitOnly ||
            !isFolder ||
            (isFolderWorkspace && !isGroupHome && item.id === 'source-control')) &&
          (!item.folderOnly || (isFolderWorkspace && !isGroupHome)) &&
          (!item.remoteHostOnly || hasRemoteHost))
  )
}
