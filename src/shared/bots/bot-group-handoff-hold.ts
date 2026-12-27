// A hand-off chain its cap stopped: the members it holds back, and the manager's judgement of it.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

/** Why the manager gave no decision, so its owner decides. */
const HANDOFF_FAILURES = [
  'limit',
  'bots-off',
  'no-engine',
  'timeout',
  'no-decision',
  'failed',
  'restarted',
  'member-gone'
] as const
export type BotGroupHandoffFailure = (typeof HANDOFF_FAILURES)[number]

export const BotGroupArbitrationSchema = lazyZodSchema(() =>
  z.object({
    /** Only this judgement settles the line, and only while it is `judging`. */
    id: z.string().min(1),
    /** `taken-over`: the owner continued, stopped the room or posted first. */
    state: z.enum(['judging', 'continued', 'redirected', 'needs-you', 'taken-over']),
    /** What the manager was called then. */
    manager: z.string(),
    /** Stopped for saying the same again, not for the number of hand-offs. */
    repeated: z.literal(true).optional(),
    /** The manager's words for its owner; beside `failure`, what its engine said. */
    reason: z.string().optional(),
    failure: z.enum(HANDOFF_FAILURES).optional().catch(undefined),
    /** Whom the manager asked instead, and what. */
    redirect: z.object({ botName: z.string(), text: z.string() }).optional()
  })
)
export type BotGroupArbitration = z.infer<typeof BotGroupArbitrationSchema>

const HeldTurnSchema = lazyZodSchema(() =>
  z.object({
    /** The turn whose reply named them. */
    operationId: z.string(),
    botIds: z.array(z.string())
  })
)

export const BotGroupPausedHandoffSchema = lazyZodSchema(() =>
  HeldTurnSchema.extend({
    /** Its owner let it go on. */
    resumed: z.literal(true).optional(),
    /** Held back from turns that ended after the chain stopped. */
    also: z.array(HeldTurnSchema).optional(),
    /** Absent on lines earlier releases saved: only the owner settles those. */
    arbitration: BotGroupArbitrationSchema.optional().catch(undefined)
  })
)
export type BotGroupPausedHandoff = z.infer<typeof BotGroupPausedHandoffSchema>

type Translate = (key: string, fallback: string, values?: Record<string, unknown>) => string

export type BotGroupHoldLine = {
  state: BotGroupArbitration['state'] | 'resumed'
  title: string
  detail?: string
  /** What the manager told the member it chose. */
  guidance?: string
  /** Continue still wakes the members held back. */
  canContinue: boolean
}

function failureText(failure: BotGroupHandoffFailure, name: string, t: Translate): string {
  switch (failure) {
    case 'limit':
      return t(
        'bots.groups.holdLimit',
        '{{name}} already let this request go on as often as it may.',
        { name }
      )
    case 'bots-off':
      return t('bots.groups.holdBotsOff', 'Bots are turned off, so {{name}} could not check.', {
        name
      })
    case 'no-engine':
      return t('bots.groups.holdNoEngine', '{{name}} has no AI engine it can use right now.', {
        name
      })
    case 'timeout':
      return t('bots.groups.holdTimeout', '{{name}} did not answer in time.', { name })
    case 'no-decision':
      return t('bots.groups.holdNoDecision', '{{name}} answered without a clear decision.', {
        name
      })
    case 'failed':
      return t('bots.groups.holdFailed', '{{name}} could not finish checking.', { name })
    case 'restarted':
      return t('bots.groups.holdRestarted', 'The app closed before {{name}} finished checking.', {
        name
      })
    case 'member-gone':
      return t(
        'bots.groups.holdMemberGone',
        'The member that should go on is paused, stopped or no longer in this group.'
      )
  }
}

/** How the room shows a stopped chain; null for a line only its owner ever settled. */
export function botGroupHoldLine(
  message: { pausedAfter?: number; pausedHandoff?: BotGroupPausedHandoff },
  t: Translate
): BotGroupHoldLine | null {
  const hold = message.pausedHandoff
  const arbitration = hold?.arbitration
  if (!hold || !arbitration) {
    return null
  }
  const { state, manager: name, reason, failure, redirect } = arbitration
  if (hold.resumed) {
    return {
      state: 'resumed',
      title: t('bots.groups.holdResumed', 'You let it go on'),
      ...(reason ? { detail: reason } : {}),
      canContinue: false
    }
  }
  switch (state) {
    case 'judging':
      return {
        state,
        title: t('bots.groups.holdJudging', '{{name}} is deciding', { name }),
        detail: arbitration.repeated
          ? t(
              'bots.groups.holdRepeatedDetail',
              'The last hand-offs said nearly the same thing. It is checking whether to go on.'
            )
          : t(
              'bots.groups.holdManyDetail',
              '{{count}} automatic hand-offs so far. It is checking whether to go on.',
              { count: message.pausedAfter ?? 1 }
            ),
        canContinue: true
      }
    case 'continued':
      return {
        state,
        title: t('bots.groups.holdContinued', '{{name}} let it go on', { name }),
        ...(reason ? { detail: reason } : {}),
        canContinue: false
      }
    case 'redirected':
      return {
        state,
        title: t('bots.groups.holdRedirected', '{{name}} asked {{bot}} to take over', {
          name,
          bot: redirect?.botName ?? ''
        }),
        ...(reason ? { detail: reason } : {}),
        ...(redirect ? { guidance: redirect.text } : {}),
        canContinue: false
      }
    case 'needs-you':
      return {
        state,
        title: failure
          ? t('bots.groups.holdWaiting', 'Paused until you decide')
          : t('bots.groups.holdNeedsYou', '{{name}} suggests you step in', { name }),
        detail: [failure && failureText(failure, name, t), reason].filter(Boolean).join(' '),
        canContinue: true
      }
    case 'taken-over':
      return {
        state,
        title: t('bots.groups.holdTakenOver', 'You stepped in, so it did not go on by itself'),
        canContinue: true
      }
  }
}
