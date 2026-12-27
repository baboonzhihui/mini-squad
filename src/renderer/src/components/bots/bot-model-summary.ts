import { useEffect, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { openBotHome, openBotHomeTab } from '@/lib/bot-home-open'
import { botHostTarget } from '@/lib/bot-hosts'
import { readModelMenuCatalog } from '@/runtime/native-chat/model-catalogs/model-menu-catalog-read'
import {
  modelMenuRequestContext,
  subscribeModelMenuInvalidation
} from '@/runtime/native-chat/model-catalogs/model-menu-invalidation'
import { useAppStore } from '@/store'
import type { AgentSessionModelCatalogResult } from '../../../../shared/agent-session/agent-session-wire'
import {
  findCatalogModel,
  getAgentSessionOptionLaunchCatalog
} from '../../../../shared/agent-session/options/agent-session-option-catalog'
import { parseAntigravityLevelModelId } from '../../../../shared/agent-session/options/catalog-providers/agent-session-option-catalog-antigravity'
import { modelNameBesideIcon } from '../../../../shared/agent-session/options/model-name-beside-icon'
import type { Bot } from '../../../../shared/bot-types'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { useBotSettingsModel } from '../settings/bots/use-bot-settings-model'
import { botAgentLabel } from './bot-presentation'
import { useClaudeThirdPartyService } from './use-claude-third-party-service'
import { setBotSettingsPlace } from './settings-view/bot-settings-place'

export type BotModelDisplay = {
  engineLabel: string
  modelLabel: string
  effortLabel: string | null
  fullLabel: string
  /** Beside the engine's icon, which stands for its name. */
  compactLabel: string
}

const EFFORT_LABELS: Record<string, string> = {
  none: 'None',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max'
}

const EMPTY_MODEL_DISPLAY: BotModelDisplay = {
  engineLabel: '',
  modelLabel: '',
  effortLabel: null,
  fullLabel: '',
  compactLabel: ''
}

const catalogCache = new Map<string, AgentSessionModelCatalogResult>()
const invalidationStops = new Map<string, () => void>()

function effortDisplay(rawEffort: string): string {
  return EFFORT_LABELS[rawEffort.toLowerCase()] ?? rawEffort
}

function resolveOptionChoiceLabel(
  options:
    | readonly {
        id: string
        kind: { type: string; choices?: readonly { value: string; label: string }[] }
      }[]
    | undefined,
  rawEffort: string
): string | null {
  const row = options?.find((option) => option.id === 'effort' || option.id === 'reasoningEffort')
  if (!row || row.kind.type !== 'select') {
    return null
  }
  return row.kind.choices?.find((choice) => choice.value === rawEffort)?.label ?? null
}

function formatModelLabel(
  modelId: string,
  agent: Bot['agent'],
  listedModels: readonly { id: string; label: string }[] | undefined,
  staticCatalog: ReturnType<typeof getAgentSessionOptionLaunchCatalog>
): { label: string; includesEffort: boolean } {
  const listed = listedModels?.find((model) => model.id === modelId)
  if (listed) {
    return { label: listed.label, includesEffort: false }
  }
  const seeded = staticCatalog ? findCatalogModel(staticCatalog, modelId) : undefined
  if (seeded) {
    return { label: seeded.label, includesEffort: false }
  }
  if (agent === 'antigravity') {
    const parsed = parseAntigravityLevelModelId(modelId)
    if (parsed) {
      const familyLabel =
        listedModels?.find((model) => model.id === parsed.family)?.label ??
        (staticCatalog ? findCatalogModel(staticCatalog, parsed.family)?.label : undefined) ??
        parsed.family
      return {
        label: `${familyLabel} · ${effortDisplay(parsed.level)}`,
        includesEffort: true
      }
    }
  }
  return { label: modelId, includesEffort: false }
}

/** Formats a bot's engine, resolved model label, effort, and speed for compact and full display. */
export function formatBotModelDisplay(args: {
  agent: Bot['agent']
  launch?: Bot['launch']
  catalog?: AgentSessionModelCatalogResult
  fallbackModel?: { id: string; label: string }
  defaultModelCopy: string
  /** Claude Code set to another company's service, and what to call that. */
  thirdParty?: { model: string | null; label: string }
}): BotModelDisplay {
  const { agent, launch, catalog, fallbackModel, defaultModelCopy, thirdParty } = args
  const engineLabel = botAgentLabel(agent)
  const staticCatalog = getAgentSessionOptionLaunchCatalog(agent)
  const listedModels = catalog && catalog.origin !== 'unknown' ? catalog.models : undefined

  let modelLabel = defaultModelCopy
  let includesEffort = false
  if (launch?.model) {
    const resolved = formatModelLabel(launch.model, agent, listedModels, staticCatalog)
    modelLabel = resolved.label
    includesEffort = resolved.includesEffort
  } else if (thirdParty?.model) {
    modelLabel = thirdParty.model
  } else if (fallbackModel?.label) {
    modelLabel = fallbackModel.label
  }

  const rawEffort = launch?.options?.effort ?? launch?.options?.reasoningEffort
  let effortLabel: string | null = null
  if (!includesEffort && rawEffort) {
    const modelOptions =
      launch?.model && staticCatalog
        ? (findCatalogModel(staticCatalog, launch.model)?.options ??
          staticCatalog.unknownModelOptions)
        : staticCatalog?.unknownModelOptions
    effortLabel = resolveOptionChoiceLabel(modelOptions, rawEffort) ?? effortDisplay(rawEffort)
  }

  const fastLabel = launch?.options?.fastMode === 'true' ? 'Fast' : null
  const includeEnginePrefix = !modelLabel.toLowerCase().startsWith(engineLabel.toLowerCase())
  const fullLabel = [
    includeEnginePrefix ? engineLabel : null,
    modelLabel,
    effortLabel,
    fastLabel,
    thirdParty?.label
  ]
    .filter(Boolean)
    .join(' · ')
  const compactLabel = [
    modelNameBesideIcon(modelLabel, engineLabel),
    effortLabel,
    fastLabel,
    thirdParty?.label
  ]
    .filter(Boolean)
    .join(' · ')

  return { engineLabel, modelLabel, effortLabel, fullLabel, compactLabel }
}

function ensureCatalogInvalidation(hostId: Bot['hostId']): void {
  if (invalidationStops.has(hostId)) {
    return
  }
  const target = botHostTarget(hostId)
  const prefix = `${hostId}\0`
  const stop = subscribeModelMenuInvalidation(target, () => {
    for (const key of catalogCache.keys()) {
      if (key.startsWith(prefix)) {
        catalogCache.delete(key)
      }
    }
  })
  invalidationStops.set(hostId, stop)
}

export function useBotModelDisplay(
  bot: Pick<Bot, 'agent' | 'hostId' | 'folderWorkspaceId' | 'launch'>
): BotModelDisplay {
  const t = useTranslate()
  const defaultModelCopy = t('bots.groups.panel.defaultModel', 'Default model')
  const agent = bot.agent
  const hostId = bot.hostId
  const explicitModelId = bot.launch?.model
  const worktreeId = bot.folderWorkspaceId ? folderWorkspaceKey(bot.folderWorkspaceId) : ''
  const inherited = useBotSettingsModel(bot, worktreeId)
  const needsLiveCatalog = Boolean(
    agent &&
    explicitModelId &&
    !(() => {
      const staticCatalog = getAgentSessionOptionLaunchCatalog(agent)
      return staticCatalog ? findCatalogModel(staticCatalog, explicitModelId) : undefined
    })()
  )
  const target = agent ? botHostTarget(hostId) : null
  const context = target ? modelMenuRequestContext(target) : ''
  const cacheKey = agent && needsLiveCatalog ? `${hostId}\0${agent}\0${context}` : null
  const [cachedCatalog, setCachedCatalog] = useState<{
    key: string
    value: AgentSessionModelCatalogResult
  } | null>(() => {
    if (!cacheKey) {
      return null
    }
    const existing = catalogCache.get(cacheKey)
    return existing ? { key: cacheKey, value: existing } : null
  })

  useEffect(() => {
    if (!cacheKey || !agent) {
      return
    }
    if (catalogCache.has(cacheKey)) {
      return
    }
    ensureCatalogInvalidation(hostId)
    const controller = new AbortController()
    void readModelMenuCatalog({ target: botHostTarget(hostId), agent }, true, controller.signal)
      .then((result) => {
        if (!result || controller.signal.aborted) {
          return
        }
        catalogCache.set(cacheKey, result)
        setCachedCatalog({ key: cacheKey, value: result })
      })
      .catch(() => undefined)
    return () => {
      controller.abort()
    }
  }, [agent, cacheKey, hostId])

  const service = useClaudeThirdPartyService(hostId, agent === 'claude')

  if (!agent) {
    return EMPTY_MODEL_DISPLAY
  }
  const catalog = cacheKey
    ? cachedCatalog?.key === cacheKey
      ? cachedCatalog.value
      : catalogCache.get(cacheKey)
    : undefined
  return formatBotModelDisplay({
    agent,
    launch: bot.launch,
    catalog,
    fallbackModel: inherited?.model,
    defaultModelCopy,
    ...(service
      ? {
          thirdParty: {
            model: service.model,
            label: t('bots.model.thirdParty', 'Third-party service, not a Claude subscription')
          }
        }
      : {})
  })
}

export function openBotModelSettings(bot: Bot): void {
  const store = useAppStore.getState()
  if (openBotHome(bot)) {
    setBotSettingsPlace('panel', { botId: bot.id, page: 'agent' })
    store.setRightSidebarTab('bot-activity')
    store.setRightSidebarOpen(true)
    void openBotHomeTab(bot)
    return
  }
  setBotSettingsPlace('page', { botId: bot.id, page: 'agent' })
  store.openSettingsTarget({ pane: 'bots', repoId: null, sectionId: bot.id })
  store.openSettingsPage()
}
