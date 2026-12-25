/** Set only by the packaged Windows app, whose launcher is the one that can use a warm CLI. */
let onActivity: (() => void) | null = null

export function setWarmCliActivityListener(listener: (() => void) | null): void {
  onActivity = listener
}

/** An agent is starting or just ran the CLI, so more commands are likely. */
export function noteWarmCliActivity(): void {
  onActivity?.()
}
