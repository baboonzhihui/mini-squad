// AI access: an AI looks at Squad's window, or drives a hidden Squad started for testing.

/** Set by the MCP server on a Squad it starts for testing, which always takes input. */
export const AI_TEST_INSTANCE_ENV = 'ORCA_AI_TEST_INSTANCE'
/** The PATH a test instance's chats run with, holding only its scripted agent. */
export const AI_TEST_CHAT_PATH_ENV = 'ORCA_AI_TEST_CHAT_PATH'
/** The socket a test instance stays connected to, and quits without. */
export const AI_TEST_OWNER_SOCKET_ENV = 'ORCA_AI_TEST_OWNER_SOCKET'
/** In the profile while AI access is off, so the MCP server sees it with Squad closed too. */
export const AI_ACCESS_OFF_FILE = 'ai-access-off'

export const APP_LOCATION_CHANNEL = 'app:location'
export const AI_VIEWED_CHANNEL = 'aiAccess:viewed'
/** What an AI just did here: looked, or clicked, typed or sent something. */
export type AiAccessUse = 'viewed' | 'acted'

/** What the window shows, as the ids a wrong jump would change. */
export type AppLocation = {
  view: string
  workspaceId?: string
  tab?: { id: string; kind: string; title: string; entityId: string }
}

export type AppWindowStatus = {
  version: string
  testInstance: boolean
  /** Whether it takes clicks, typing and messages; the Squad in use only while its owner allows it. */
  canAct: boolean
  window: { open: boolean; width: number; height: number; visible: boolean }
  location: AppLocation | null
}

export type AppWindowRegion = { x: number; y: number; width: number; height: number }

export type AppWindowScreenshot = {
  /** Base64 PNG. */
  data: string
  width: number
  height: number
}

export type AppWindowSnapshot = { text: string; truncated: boolean; location: AppLocation | null }

export type AppWindowAction =
  | { kind: 'click'; ref: string; button?: 'left' | 'right'; clicks?: number }
  | { kind: 'type'; ref?: string; text: string; replace?: boolean; submit?: boolean }
  | { kind: 'key'; keys: string }
  | { kind: 'scroll'; ref?: string; x?: number; y?: number }
  | { kind: 'resize'; width: number; height: number }

export type AppNavigationEntry = AppLocation & { at: number }
export type AppErrorEntry = { at: number; message: string }

export type AppWindowActivity = { navigation: AppNavigationEntry[]; errors: AppErrorEntry[] }

export type AppWindowActionResult = AppWindowActivity & { location: AppLocation | null }
