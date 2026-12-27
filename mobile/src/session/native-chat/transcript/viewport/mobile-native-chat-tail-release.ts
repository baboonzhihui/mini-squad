import { createContext } from 'react'

/** Stops the transcript following its end, for a row the reader opens so that it grows downward. */
export const MobileNativeChatTailReleaseContext = createContext<(() => void) | null>(null)
