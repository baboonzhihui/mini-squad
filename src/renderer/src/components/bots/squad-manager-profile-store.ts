// What the manager is called and its picture, as its owner set them; read once for every place that shows it.
import { useSyncExternalStore } from 'react'
import * as z from 'zod'
import {
  SQUAD_MANAGER_TITLE,
  type SquadManagerProfile
} from '../../../../shared/bots/squad-manager'
import { callBotRpc, ownBotHost } from '@/lib/bot-hosts'
import { onBotsChanged } from '@/lib/bots-changed-window-event'

const ProfileSchema = z.object({ name: z.string().min(1), avatar: z.string().nullable() })

let profile: SquadManagerProfile = { name: SQUAD_MANAGER_TITLE, avatar: null }
let turn = 0
let stop: (() => void) | null = null
const listeners = new Set<() => void>()

/** A slower earlier answer never undoes a later one. */
async function take(call: Promise<unknown>): Promise<void> {
  const mine = ++turn
  const next = ProfileSchema.parse(await call)
  if (mine === turn && (next.name !== profile.name || next.avatar !== profile.avatar)) {
    profile = next
    listeners.forEach((listener) => listener())
  }
}

/** An unreachable host keeps the last known name. */
function read(): void {
  void take(callBotRpc<unknown>(ownBotHost(), 'squad.manager.profile', {})).catch(() => {})
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (!stop) {
    stop = onBotsChanged(read, ownBotHost().hostId, { kinds: ['bot'] })
    read()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      stop?.()
      stop = null
    }
  }
}

export function useSquadManagerProfile(): SquadManagerProfile {
  return useSyncExternalStore(subscribe, () => profile)
}

export function updateSquadManagerProfile(changes: Partial<SquadManagerProfile>): Promise<void> {
  return take(callBotRpc<unknown>(ownBotHost(), 'squad.manager.update', changes))
}
