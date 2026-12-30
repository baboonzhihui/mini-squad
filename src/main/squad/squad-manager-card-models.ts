// The manager writes a model by the name its owner said. The card holds the id the engine starts on,
// or says that no model, or more than one, goes by that name.
import type { Bot, BotAgent } from '../../shared/bot-types'
import { optionCatalogAgent } from '../../shared/agent-session/options/option-catalog-agent'
import type { SquadManagerReplyParsed } from '../../shared/bots/squad-manager-reply'
import { squadModelId, type SquadModelIssue } from '../../shared/bots/squad-model-names'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

type ListedModel = { id: string; label: string; description?: string }
/** Null when the engine's list could not be read: the name then stays as written. */
export type ReadEngineModels = (agent: BotAgent) => Promise<readonly ListedModel[] | null>

/** The reply is waiting to be shown, so an engine slow to list its models is not waited for. */
const LIST_WAIT_MS = 8_000

export function engineModelsReader(
  runtime: Pick<OrcaRuntimeService, 'structuredAgentModelCatalog'>
): ReadEngineModels {
  return async (agent) => {
    try {
      const catalog = await runtime.structuredAgentModelCatalog()
      const listing = await catalog?.read({
        agent: optionCatalogAgent(agent),
        waitForListing: true,
        progress: false,
        deadline: Date.now() + LIST_WAIT_MS
      })
      return listing && listing.origin !== 'unknown' && listing.models.length > 0
        ? listing.models
        : null
    } catch (error) {
      console.warn('[squad-manager] could not list the models of', agent, error)
      return null
    }
  }
}

export async function withCardModels(
  reply: SquadManagerReplyParsed,
  bots: readonly Pick<Bot, 'id' | 'agent' | 'launch'>[],
  read: ReadEngineModels
): Promise<SquadManagerReplyParsed> {
  const lists = new Map<BotAgent, ReturnType<ReadEngineModels>>()
  const named = async (
    agent: BotAgent | undefined,
    model: string | null | undefined
  ): Promise<{ model?: string | null; modelIssue?: SquadModelIssue }> => {
    if (!model || !agent) {
      return model === undefined ? {} : { model }
    }
    const list = lists.get(agent) ?? read(agent)
    lists.set(agent, list)
    const models = await list
    const found = models ? squadModelId(model, models) : { id: model }
    return 'id' in found ? { model: found.id } : { model, modelIssue: found.issue }
  }
  const { proposal, botAction } = reply
  return {
    ...reply,
    ...(proposal
      ? {
          proposal: {
            ...proposal,
            members: await Promise.all(
              proposal.members.map(async (member) => {
                if (member.kind === 'existing') {
                  const { agent, model, modelIssue: _written, ...kept } = member
                  const bot = bots.find((entry) => entry.id === member.botId)
                  const moved = agent !== undefined && agent !== bot?.agent
                  const found = await named(agent ?? bot?.agent, model)
                  // What it already runs on is no change to confirm.
                  const changed =
                    found.model !== undefined &&
                    (moved || found.model !== (bot?.launch?.model ?? null))
                  return { ...kept, ...(moved ? { agent } : {}), ...(changed ? found : {}) }
                }
                const { model, modelIssue } = await named(member.bot.agent, member.bot.model)
                return { ...member, bot: { ...member.bot, model: model ?? undefined }, modelIssue }
              })
            )
          }
        }
      : {}),
    ...(botAction
      ? {
          botAction: {
            ...botAction,
            operations: await Promise.all(
              botAction.operations.map(async (operation) => {
                if (operation.action === 'delete') {
                  return operation
                }
                if (operation.action === 'create') {
                  const { bot } = operation
                  const { model, modelIssue } = await named(bot.agent, bot.model)
                  return { ...operation, bot: { ...bot, model: model ?? undefined }, modelIssue }
                }
                const agent =
                  operation.agent ?? bots.find((bot) => bot.id === operation.botId)?.agent
                const { modelIssue: _written, ...update } = operation
                return { ...update, ...(await named(agent, operation.model)) }
              })
            )
          }
        }
      : {})
  }
}
