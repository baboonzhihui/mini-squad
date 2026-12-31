import { useState } from 'react'

export type PendingWork = {
  isPending: (key: string) => boolean
  /** Runs work that reports its own failures; its row's buttons are off meanwhile. */
  run: (key: string, work: () => Promise<unknown>) => void
}

export function usePendingWork(): PendingWork {
  const [keys, setKeys] = useState<ReadonlySet<string>>(new Set())
  return {
    isPending: (key) => keys.has(key),
    run: (key, work) => {
      setKeys((previous) => new Set(previous).add(key))
      void work().finally(() =>
        setKeys((previous) => new Set([...previous].filter((entry) => entry !== key)))
      )
    }
  }
}
