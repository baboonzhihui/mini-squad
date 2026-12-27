// Images the owner attaches to a message to the manager, kept in this computer's attachment store as
// any chat's are. Other files go in the text as paths, which the manager reads where they are.
import { AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT } from '../../shared/agent-session/agent-session-attachments'
import type { BotFailure } from '../../shared/bots/bot-failure-copy'
import type { SquadManagerImage } from '../../shared/bots/squad-manager'
import {
  admitStoredAttachmentImages,
  assertLocalImagesFit,
  copyLocalAttachmentToStore,
  type BotAttachmentStore
} from '../bots/bot-attachment-images'

const LABELS = {
  tooMany: 'groupImagesTooMany',
  tooLarge: 'groupImagesTooLarge',
  notStored: 'groupImageNotStored'
} as const

/** Said on the manager's page, which speaks for itself rather than for a group. */
function refused({ code, params }: BotFailure): Error {
  const name = params?.name ?? params?.names ?? '图片'
  const said: Partial<Record<BotFailure['code'], string>> = {
    groupImagesTooMany: `一条消息最多附 ${AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT} 张图片`,
    groupImagesTooLarge: `这些图片一共 ${params?.totalMb} MB，一条消息最多 ${params?.maxMb} MB`,
    attachmentTooLarge: `${name} 超过 ${params?.maxMb} MB`,
    attachmentUploading: `${name} 还在上传，请稍等`,
    attachmentExpired: `${name} 已失效，请重新附加`
  }
  return new Error(said[code] ?? `读不到 ${name}，请重新附加`)
}

/** `local`: this computer's own window sent, so its files are copied in; others name stored ones. */
export async function keepSquadManagerImages(
  store: BotAttachmentStore | null,
  paths: readonly string[],
  local: boolean
): Promise<SquadManagerImage[]> {
  if (paths.length === 0) {
    return []
  }
  if (!store) {
    throw new Error('现在还不能附图片，请稍后重试')
  }
  const unique = [...new Set(paths)]
  if (local) {
    await assertLocalImagesFit(store, paths, LABELS, refused)
  }
  const kept = local
    ? await Promise.all(unique.map((path) => copyLocalAttachmentToStore(store, path, refused)))
    : unique
  // One per attachment, in order, so each [Image #N] in the text names its own.
  const images = await admitStoredAttachmentImages(
    store,
    paths.map((path) => kept[unique.indexOf(path)]!),
    LABELS,
    refused
  )
  return images.map(({ path, name }) => ({ path, name }))
}
