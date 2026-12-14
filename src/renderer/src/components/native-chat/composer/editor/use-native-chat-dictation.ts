import type { NativeChatComposerInput } from './native-chat-composer-input'
import type { RefObject } from 'react'

const noop = (): void => {}

export function useNativeChatDictation(
  _textareaRef: RefObject<NativeChatComposerInput | null>,
  _disabled: boolean
): {
  dictationDisabled: boolean
  isDictating: boolean
  isDictationHoldMode: boolean
  toggleDictation: () => void
  startHoldDictation: () => void
  stopHoldDictation: () => void
} {
  return {
    dictationDisabled: true,
    isDictating: false,
    isDictationHoldMode: false,
    toggleDictation: noop,
    startHoldDictation: noop,
    stopHoldDictation: noop
  }
}

export function nativeChatDictationFieldProps(
  dictation: ReturnType<typeof useNativeChatDictation>
) {
  return {
    dictationDisabled: dictation.dictationDisabled,
    isDictating: dictation.isDictating,
    isDictationHoldMode: dictation.isDictationHoldMode,
    onDictationToggle: dictation.toggleDictation,
    onDictationHoldStart: dictation.startHoldDictation,
    onDictationHoldEnd: dictation.stopHoldDictation
  }
}
