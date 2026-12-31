import { useCallback, useMemo, useState } from 'react'
import { toast } from 'sonner'
import type { Bot } from '../../../../shared/bot-types'
import type { SquadBotAction, SquadBotOperation } from '../../../../shared/bots/squad-bot-action'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { useAppStore } from '@/store'
import { botActionErrors } from './squad-manager-cards'
import { applySquadBotOperations } from './squad-manager-contract'
import { squadManagerErrorMessage } from './squad-manager-errors'
import type { SettleSquadCard } from './squad-manager-messages'

/** The bot-changes card the owner is looking at: edited here, carried out on the host. */
export function useSquadManagerBotAction(bots: readonly Bot[], onSettled: SettleSquadCard) {
  const disabledTuiAgents = useAppStore((state) => state.settings?.disabledTuiAgents)
  const [action, setAction] = useState<SquadBotAction | null>(null)
  /** One a row, so editing a new bot's name keeps its row and focus. */
  const [keys, setKeys] = useState<readonly string[]>([])
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState<string | null>(null)
  /** Each changed bot's SOUL.md as the card shows it, so a newer edit is never overwritten. */
  const [souls, setSouls] = useState<Readonly<Record<string, string>>>({})
  const errors = useMemo(
    () => (action ? botActionErrors(action, bots, disabledTuiAgents) : new Map<string, string>()),
    [action, bots, disabledTuiAgents]
  )
  const waitingForSoul =
    action?.operations.some(
      (operation) =>
        operation.action === 'update' &&
        operation.soul !== undefined &&
        souls[operation.botId] === undefined
    ) ?? false

  const show = (next: SquadBotAction | null): void => {
    setAction(next)
    setKeys((next?.operations ?? []).map(() => createNonSecureContextUuid()))
    setApplyError(null)
  }
  const confirm = async (): Promise<void> => {
    if (!action || applying || errors.size > 0 || waitingForSoul) {
      return
    }
    setApplying(true)
    setApplyError(null)
    try {
      const results = await applySquadBotOperations(action.operations, souls)
      const left = action.operations.filter((_operation, index) => !results[index]?.ok)
      const done = results.flatMap((result) => (result.ok ? [result.name] : []))
      if (done.length > 0) {
        toast.success(`已完成：${done.join('、')}`)
      }
      if (left.length === 0) {
        onSettled(action.actionId, 'applied')
        setAction(null)
      } else {
        setAction({ ...action, operations: left })
        setKeys(keys.filter((_key, index) => !results[index]?.ok))
        setApplyError(results.flatMap((result) => (result.ok ? [] : [result.error])).join('；'))
      }
    } catch (error) {
      setApplyError(squadManagerErrorMessage(error))
    }
    setApplying(false)
  }
  const cancel = (): void => {
    if (action && !applying) {
      onSettled(action.actionId, 'dismissed')
      show(null)
    }
  }
  return {
    action,
    errors,
    applying,
    applyError,
    waitingForSoul,
    keys,
    soulRead: useCallback(
      (botId: string, soul: string): void =>
        setSouls((current) => (current[botId] === soul ? current : { ...current, [botId]: soul })),
      []
    ),
    show,
    change: (index: number, operation: SquadBotOperation): void => {
      setAction(
        (current) =>
          current && { ...current, operations: current.operations.with(index, operation) }
      )
      setApplyError(null)
    },
    remove: (index: number): void => {
      if (action && action.operations.length === 1) {
        cancel()
        return
      }
      setAction(
        (current) => current && { ...current, operations: current.operations.toSpliced(index, 1) }
      )
      setKeys((current) => current.toSpliced(index, 1))
      setApplyError(null)
    },
    confirm,
    cancel
  }
}
