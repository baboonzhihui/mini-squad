// "Reveal current" for the Bots section: unfold it, then scroll the bot's row into view and flash it.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import {
  SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT,
  type ScrollToCurrentWorkspaceRevealRequestDetail
} from '@/lib/workspace/navigation/scroll-to-current-workspace-status'
import { revealElementInScrollContainer } from '@/components/sidebar/worktree-list/navigation/worktree-sidebar-reveal'
import { readSidebarRevealTarget } from '@/components/sidebar/sidebar-reveal-target-state'
import { BOTS_GROUP_KEY } from '../../../../shared/sidebar-list/sections/group-keys'
import {
  sidebarRevealTargetKey,
  type SidebarBotsRevealTarget
} from '../../../../shared/sidebar-list/sidebar-reveal-target'
import { findBotsRevealRow } from './bots-sidebar-reveal-dom'
import { startBotsRevealGlow, type BotsRevealGlow } from './bots-sidebar-reveal-glow'
import { seekDistantBotSidebarRow } from './bot-sidebar-virtual-scroll'

/** Past it, a row that never mounted (filtered out meanwhile) ends the request. */
const BOTS_REVEAL_MAX_WAIT_MS = 10_000

type BotsRevealRequest = {
  target: SidebarBotsRevealTarget
  /** "Reveal current" glows its row; an activation's reveal only scrolls to it. */
  glow: boolean
}

type LiveRequest = {
  request: BotsRevealRequest
  sought: boolean
  frame: number | null
  timer: number
}

/** The Bots section's side of "Reveal current". `listShown`: the section is unfolded and has rows.
 *  Returns the entry being revealed, which the virtual list keeps mounted. */
export function useBotsSidebarReveal(
  listRef: React.RefObject<HTMLDivElement | null>,
  listShown: boolean,
  /** Runs as a request starts: a search hiding the list ends, so the revealed row shows. */
  beforeReveal: () => void
): string | null {
  const [request, setRequest] = useState<BotsRevealRequest | null>(null)
  const live = useRef<LiveRequest | null>(null)
  const glow = useRef<BotsRevealGlow | null>(null)
  const beforeRevealRef = useRef(beforeReveal)
  useLayoutEffect(() => {
    beforeRevealRef.current = beforeReveal
  })

  const finish = useCallback((entry: LiveRequest | null) => {
    if (!entry) {
      return
    }
    if (entry.frame !== null) {
      window.cancelAnimationFrame(entry.frame)
    }
    window.clearTimeout(entry.timer)
    if (live.current === entry) {
      live.current = null
    }
    setRequest((current) => (current === entry.request ? null : current))
  }, [])

  const attempt = useCallback(
    (entry: LiveRequest) => {
      const container = listRef.current
      if (!container || live.current !== entry) {
        return
      }
      const { target } = entry.request
      if (!entry.sought) {
        entry.sought = seekDistantBotSidebarRow(container, target)
      }
      if (entry.frame !== null) {
        return
      }
      // A frame later, once the virtual list has placed the row it sought.
      entry.frame = window.requestAnimationFrame(() => {
        entry.frame = null
        const row = live.current === entry ? findBotsRevealRow(container, target) : null
        if (!row) {
          return
        }
        revealElementInScrollContainer(container, row, 'smooth')
        glow.current?.end()
        glow.current = entry.request.glow ? startBotsRevealGlow(container, target, row) : null
        finish(entry)
      })
    },
    [finish, listRef]
  )

  useEffect(() => {
    const onRequest = (event: Event): void => {
      const detail:
        | (ScrollToCurrentWorkspaceRevealRequestDetail & { beginRename?: boolean })
        | undefined = event instanceof CustomEvent ? event.detail : undefined
      if (detail?.target?.type === 'sidebar-row') {
        return
      }
      const target = readSidebarRevealTarget()
      if (target.section !== 'bots') {
        return
      }
      beforeRevealRef.current()
      const { collapsedGroups, toggleCollapsedGroup } = useAppStore.getState()
      if (collapsedGroups.has(BOTS_GROUP_KEY)) {
        toggleCollapsedGroup(BOTS_GROUP_KEY)
      }
      if (detail?.beginRename === true && target.worker) {
        toast.info(
          translate(
            'sidebar.revealCurrent.renameUnlisted',
            'This workspace isn’t listed in the sidebar right now, so it can’t be renamed there.'
          )
        )
      }
      finish(live.current)
      const entry: LiveRequest = {
        request: { target, glow: detail?.highlight !== false },
        sought: false,
        frame: null,
        timer: window.setTimeout(() => finish(entry), BOTS_REVEAL_MAX_WAIT_MS)
      }
      live.current = entry
      setRequest(entry.request)
    }
    window.addEventListener(SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT, onRequest)
    return () => {
      window.removeEventListener(SCROLL_TO_CURRENT_WORKSPACE_REVEAL_REQUEST_EVENT, onRequest)
    }
  }, [finish])

  // The row mounts as the section unfolds or the list scrolls: look again on each change to it.
  useEffect(() => {
    const entry = live.current
    const container = listRef.current
    if (!request || entry?.request !== request || !container) {
      return
    }
    attempt(entry)
    const observer = new MutationObserver(() => attempt(entry))
    observer.observe(container, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [request, listShown, attempt, listRef])

  // What is in front moved (another workspace, tab or view): the request is stale; drop it.
  useEffect(() => {
    if (!request) {
      return
    }
    const key = sidebarRevealTargetKey(request.target)
    return useAppStore.subscribe(() => {
      if (
        live.current?.request === request &&
        sidebarRevealTargetKey(readSidebarRevealTarget()) !== key
      ) {
        finish(live.current)
      }
    })
  }, [request, finish])

  useEffect(
    () => () => {
      finish(live.current)
      glow.current?.end()
      glow.current = null
    },
    [finish]
  )

  return request?.target.entryKey ?? null
}
