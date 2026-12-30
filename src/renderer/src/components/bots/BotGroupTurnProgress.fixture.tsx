import { useState } from 'react'
import { defineFixture } from '../../component-fixtures/component-fixture'
import type { BotGroupTurnProgress as Progress } from '../../../../shared/bots/bot-group-turn-progress'
import { BotGroupTurnProgress } from './BotGroupTurnProgress'

// A running member's progress: just begun, mid-work, a long check, silent too long, and waiting.
const MIN = 60_000

function states(now: number): Record<string, Progress> {
  const base = { asking: false, changedFiles: 0, lastActivityAt: now }
  return {
    begun: { ...base, stages: [], current: null },
    looking: {
      ...base,
      stages: [{ phase: 'looking', ms: 12_000 }],
      current: {
        phase: 'looking',
        detail: 'system-tray.ts',
        since: now - 12_000,
        command: false,
        commandRunning: false
      }
    },
    checking: {
      ...base,
      stages: [
        { phase: 'looking', ms: 6 * MIN },
        { phase: 'editing', ms: 40_000 },
        { phase: 'checking', ms: 0 }
      ],
      changedFiles: 9,
      current: {
        phase: 'checking',
        detail: 'pnpm check:changed',
        since: now - 2 * MIN,
        command: true,
        commandRunning: true
      }
    },
    quiet: {
      ...base,
      stages: [{ phase: 'looking', ms: 4 * MIN }],
      lastActivityAt: now - 4 * MIN,
      current: {
        phase: 'looking',
        detail: 'main-window-visibility-of-the-app.ts',
        since: now - 5 * MIN,
        command: false,
        commandRunning: false
      }
    },
    asking: { ...base, stages: [], current: null, asking: true }
  }
}

function States(): React.JSX.Element {
  const [shown] = useState(() => Object.entries(states(Date.now())))
  return (
    <div data-native-chat-root className="flex flex-col items-start gap-4 p-4">
      {shown.map(([name, progress]) => (
        <div
          key={name}
          className="w-fit max-w-[85%] space-y-3 rounded-2xl rounded-tl-sm border border-border/70 bg-muted/40 px-4 py-3"
        >
          {name === 'checking' ? (
            <p className="text-sm">Got it. The tooltip likely comes from the tray.</p>
          ) : null}
          <BotGroupTurnProgress progress={progress} onOpenChat={() => {}} onStop={() => {}} />
        </div>
      ))}
    </div>
  )
}

export const all = defineFixture({ width: 560, render: () => <States /> })
