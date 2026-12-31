// Computes a session's next saved launch options, keeping group overrides scoped to edited keys.
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { unpickedFastModeIsOff } from '../../../../shared/agent-session/options/model-catalog/agent-model-catalog-ownership'
import { groupMemberOptionsAfterLaunchEdit } from '../../../../shared/bots/bot-launch'
import { STRUCTURED_LAUNCH_SEED_OPTION_IDS } from '../../../../shared/native-chat/input/session-options/native-chat-session-option-defaults'
import {
  samePickedOptionKeys,
  shallowOptionsEqual
} from '../../../runtime/agent-session/records/agent-session-record-options'

const LAUNCH_SEED_KEY_SET: ReadonlySet<string> = new Set(STRUCTURED_LAUNCH_SEED_OPTION_IDS)

export type LaunchOptionsEdit = {
  options: Readonly<Record<string, string>>
  previousOptions?: Readonly<Record<string, string>>
  editedKeys?: readonly string[]
}

export function mergePendingLaunchEdit(
  older: LaunchOptionsEdit,
  incoming: LaunchOptionsEdit
): LaunchOptionsEdit {
  const { previousOptions: mine, ...rest } = incoming
  if (older.editedKeys && rest.editedKeys) {
    return {
      ...rest,
      ...(older.previousOptions ? { previousOptions: older.previousOptions } : {}),
      editedKeys: [...new Set([...older.editedKeys, ...rest.editedKeys])]
    }
  }
  return older.previousOptions && mine
    ? { ...rest, previousOptions: { ...older.previousOptions, ...mine } }
    : rest
}

export function computeNextLaunchOptions(
  previous: Readonly<Record<string, string>>,
  provider: string,
  def: { restingOptions: { acceptsKey: (key: string) => boolean } },
  { options: botOptions, previousOptions: prevLaunch, editedKeys }: LaunchOptionsEdit,
  previousPicked?: readonly string[]
) {
  const groupResult =
    editedKeys && isTuiAgent(provider)
      ? groupMemberOptionsAfterLaunchEdit(
          provider,
          previous,
          botOptions,
          editedKeys,
          previousPicked
        )
      : null
  const options = groupResult ? groupResult.options : botOptions
  const accepts = (key: string) => def.restingOptions.acceptsKey(key)
  const nextModel = options.model !== undefined && accepts('model') ? options.model : undefined
  const modelCleared = prevLaunch?.model !== undefined && nextModel === undefined
  const modelChanged = nextModel !== undefined && nextModel !== previous.model
  const nextOptions = Object.fromEntries(
    Object.entries(previous).filter(([key]) => !LAUNCH_SEED_KEY_SET.has(key))
  )
  const clearedKeys: string[] = []
  const fastHandledInPlace = unpickedFastModeIsOff(provider) && accepts('fastMode')
  for (const key of STRUCTURED_LAUNCH_SEED_OPTION_IDS) {
    const next = options[key] !== undefined && accepts(key) ? options[key] : undefined
    const wasPinned = prevLaunch ? prevLaunch[key] !== undefined : previous[key] !== undefined
    if (next !== undefined) {
      nextOptions[key] = next
    } else if (wasPinned || (key !== 'model' && (modelCleared || modelChanged))) {
      if (previous[key] !== undefined && !(key === 'fastMode' && fastHandledInPlace)) {
        clearedKeys.push(key)
      }
    } else if (previous[key] !== undefined) {
      nextOptions[key] = previous[key]
    }
  }
  const nextPicked = groupResult ? groupResult.pickedOptionKeys : undefined
  const pickedChanged =
    nextPicked !== undefined && !samePickedOptionKeys(previousPicked, nextPicked)
  return shallowOptionsEqual(previous, nextOptions) && !pickedChanged
    ? null
    : {
        nextOptions,
        clearedKeys,
        fastHandledInPlace,
        ...(pickedChanged ? { pickedOptionKeys: nextPicked.length > 0 ? nextPicked : null } : {})
      }
}
