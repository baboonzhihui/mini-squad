import { useEffect, useState } from 'react'
import { useAppStore } from '@/store'

// The current picture only, so every message shares one read and a replaced one is let go.
let loaded: { version: string; src: Promise<string | null> } | null = null

function readUserAvatarSrc(version: string): Promise<string | null> {
  if (loaded?.version !== version) {
    const src = window.api.userAvatar.read().then(
      (png) => (png ? `data:image/png;base64,${png}` : null),
      () => null
    )
    const entry = { version, src }
    loaded = entry
    void src.then((read) => {
      // A failed read is tried again by whatever shows the picture next.
      if (read === null && loaded === entry) {
        loaded = null
      }
    })
  }
  return loaded.src
}

/** The picture this computer's user uploaded, as a data URL; null shows the default icon. */
export function useUserAvatarSrc(): string | null {
  const version = useAppStore((state) => state.settings?.userAvatar ?? null)
  const [shown, setShown] = useState<{ version: string; src: string | null } | null>(null)
  useEffect(() => {
    if (!version) {
      return
    }
    let live = true
    void readUserAvatarSrc(version).then((src) => {
      if (live) {
        setShown({ version, src })
      }
    })
    return () => {
      live = false
    }
  }, [version])
  // A replaced picture stays until the new one is read, so nothing flashes the default icon.
  return version ? (shown?.src ?? null) : null
}
