import { useCallback, useRef } from 'react'

export function useAgentLaunchPickerSearchFocus() {
  const searchInput = useRef<HTMLInputElement>(null)
  const popupFocusReady = useRef(false)
  const setSearchInput = useCallback((input: HTMLInputElement | null) => {
    searchInput.current = input
    if (popupFocusReady.current) {
      input?.focus({ preventScroll: true })
    }
  }, [])
  return { searchInput, popupFocusReady, setSearchInput }
}
