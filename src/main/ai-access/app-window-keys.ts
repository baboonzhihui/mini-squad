/** `Control+Shift+K` or `Enter` as the DevTools protocol's key event. */
export type AppWindowKey = {
  key: string
  code: string
  windowsVirtualKeyCode: number
  modifiers: number
  text?: string
}

const MODIFIERS: Readonly<Record<string, number>> = {
  alt: 1,
  control: 2,
  ctrl: 2,
  meta: 4,
  cmd: 4,
  shift: 8
}

const NAMED_KEYS: Readonly<Record<string, [key: string, code: number, text?: string]>> = {
  enter: ['Enter', 13, '\r'],
  escape: ['Escape', 27],
  esc: ['Escape', 27],
  tab: ['Tab', 9],
  backspace: ['Backspace', 8],
  delete: ['Delete', 46],
  space: ['Space', 32, ' '],
  arrowup: ['ArrowUp', 38],
  arrowdown: ['ArrowDown', 40],
  arrowleft: ['ArrowLeft', 37],
  arrowright: ['ArrowRight', 39],
  home: ['Home', 36],
  end: ['End', 35],
  pageup: ['PageUp', 33],
  pagedown: ['PageDown', 34]
}

export function parseAppWindowKeys(keys: string): AppWindowKey {
  const parts = keys.split('+').map((part) => part.trim())
  const last = parts.pop() ?? ''
  let modifiers = 0
  for (const part of parts) {
    const bit = MODIFIERS[part.toLowerCase()]
    if (bit === undefined) {
      throw new Error(`Unknown modifier "${part}". Use Control, Shift, Alt or Meta.`)
    }
    modifiers |= bit
  }
  const named = NAMED_KEYS[last.toLowerCase()]
  // Only Shift still types; Control or Alt with a key is a shortcut.
  const types = (modifiers & ~MODIFIERS.shift) === 0
  if (named) {
    const [name, windowsVirtualKeyCode, text] = named
    return {
      key: name === 'Space' ? ' ' : name,
      code: name,
      windowsVirtualKeyCode,
      modifiers,
      ...(text && types ? { text } : {})
    }
  }
  const functionKey = /^f([1-9]|1[0-2])$/i.exec(last)
  if (functionKey) {
    const code = `F${functionKey[1]}`
    return { key: code, code, windowsVirtualKeyCode: 111 + Number(functionKey[1]), modifiers }
  }
  if (!/^[a-z0-9]$/i.test(last)) {
    throw new Error(`Unknown key "${last}". Use a letter, a digit, F1–F12 or a name such as Enter.`)
  }
  const upper = last.toUpperCase()
  const key = modifiers & MODIFIERS.shift ? upper : last.toLowerCase()
  return {
    key,
    code: /\d/.test(last) ? `Digit${last}` : `Key${upper}`,
    windowsVirtualKeyCode: upper.charCodeAt(0),
    modifiers,
    ...(types ? { text: key } : {})
  }
}
