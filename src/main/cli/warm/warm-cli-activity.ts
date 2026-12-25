/** Set only by the packaged Windows app, whose launcher is the one that can use a warm CLI. */
let onActivity: (() => void) | null = null

export function setWarmCliActivityListener(listener: (() => void) | null): void {
  onActivity = listener
}

/** An agent is starting, got a message or ran the CLI, so commands are likely soon. */
export function noteWarmCliActivity(): void {
  onActivity?.()
}
