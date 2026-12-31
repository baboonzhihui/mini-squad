import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStateValue } from '@/store/retained-views/app-state-view'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import {
  hasEnabledWorkspaceCleanupRule,
  type WorkspaceCleanupRules
} from '../../../../../shared/workspace-cleanup/workspace-cleanup-policy'
import { matchesSettingsSearch } from '../search/settings-search'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsHostScopeUnavailableNotice } from '../host-scope/SettingsHostScopePicker'
import type { SettingsHostScope } from '../host-scope/settings-host-scope'
import { useWorkspaceCleanupHostRules } from './use-workspace-cleanup-host-rules'
import { useWorkspaceCleanupHostActivity } from './use-workspace-cleanup-host-activity'
import { WorkspaceCleanupAutomaticSection } from './workspace-cleanup-automatic-section'
import { WorkspaceCleanupManualSection } from './workspace-cleanup-manual-section'
import { WorkspaceCleanupActivitySection } from './workspace-cleanup-activity-section'
import { WorkspaceCleanupDeletedGroups } from './workspace-cleanup-deleted-groups'
import { WorkspaceCleanupGroupSection } from './workspace-cleanup-group-section'
import { CleanupFold } from './overview/cleanup-fold'
import { CleanupOverviewSections } from './overview/cleanup-overview-sections'
import { useGroupCleanupPolicy } from './use-group-cleanup-policy'
import { WorkspaceCleanupProtectionSection } from './workspace-cleanup-protection-section'
import { summarizeMatches } from './workspace-cleanup-preview-matches'
import { WorkspaceCleanupRuleRows } from './workspace-cleanup-rule-rows'
import {
  setWorkspaceCleanupRuleEnabled,
  type WorkspaceCleanupRuleKey
} from './workspace-cleanup-rule-keys'
import { WorkspaceCleanupRuleChangeDialog } from './workspace-cleanup-rule-change-dialog'
import { getWorkspaceCleanupSettingsSearchParts } from './workspace-cleanup-settings-search'
import { useWorkspaceCleanupChangeFlow } from './use-workspace-cleanup-change-flow'
import { useWorkspaceCleanupRulePreviews } from './use-workspace-cleanup-rule-previews'

type WorkspaceCleanupPaneProps = {
  hostScope: SettingsHostScope
  settings: GlobalSettings | null
  updateSettings: (updates: Partial<GlobalSettings>) => Promise<void> | void
}

/** The archive and cleanup page: its days, what waits for its owner, what is open, archived or left
 *  behind, then the workspace rules and past cleanups, folded. */
export function WorkspaceCleanupSettingsPane({
  botRuleOnly = false,
  ...props
}: WorkspaceCleanupPaneProps & { botRuleOnly?: boolean }): React.JSX.Element {
  return botRuleOnly || !props.hostScope.available ? (
    <WorkspaceRulesSections {...props} botRuleOnly={botRuleOnly} />
  ) : (
    <>
      <GroupCleanupSections {...props} />
      <WorkspaceRulesSections {...props} botRuleOnly={false} />
    </>
  )
}

function GroupCleanupSections({
  hostScope,
  settings,
  updateSettings
}: WorkspaceCleanupPaneProps): React.JSX.Element {
  const query = useAppStateValue((state) => state.settingsSearchQuery)
  const search = getWorkspaceCleanupSettingsSearchParts()
  const policyState = useGroupCleanupPolicy(hostScope.target, settings, updateSettings)
  return (
    <>
      {matchesSettingsSearch(query, [search.groupAutoArchive, search.groupAutoDelete]) ? (
        <WorkspaceCleanupGroupSection {...policyState} />
      ) : null}
      <CleanupOverviewSections owner={hostScope.target} policy={policyState.policy} query={query} />
    </>
  )
}

function WorkspaceRulesSections({
  hostScope,
  settings,
  updateSettings,
  botRuleOnly
}: WorkspaceCleanupPaneProps & { botRuleOnly: boolean }): React.JSX.Element | null {
  const t = useTranslate()
  const owner = hostScope.target
  const query = useAppStateValue((state) => state.settingsSearchQuery)
  const { hostRules, readLatest, reload, update } = useWorkspaceCleanupHostRules(
    owner,
    settings,
    updateSettings
  )
  const rules = hostRules.state === 'ready' ? hostRules.rules : null
  const supportsBotWorkspaces = hostRules.state === 'ready' ? hostRules.supportsBotWorkspaces : true
  const { hostReport, preview, cleaningUp, cleanUpNow, previewRules, adoptPreview } =
    useWorkspaceCleanupHostActivity(owner, botRuleOnly ? null : rules, supportsBotWorkspaces)
  const matches = useMemo(() => summarizeMatches(preview), [preview])
  const flow = useWorkspaceCleanupChangeFlow<WorkspaceCleanupRules, WorkspaceCleanupRules>({
    owner,
    readBaseline: readLatest,
    shouldPreview: (_latest, nextRules) => hasEnabledWorkspaceCleanupRule(nextRules),
    previewPair: (latest, nextRules) =>
      Promise.all([previewRules(nextRules), previewRules(latest)]),
    save: async (nextRules, nextPreview) => {
      const saved = await update(nextRules)
      if (saved && nextPreview) {
        adoptPreview(nextRules, nextPreview)
      }
      return saved
    }
  })
  const rulePreviews = useWorkspaceCleanupRulePreviews({
    scopeKey: owner.kind === 'environment' ? owner.environmentId : 'local',
    rules,
    busy: flow.busy,
    runPreview: previewRules
  })
  const search = getWorkspaceCleanupSettingsSearchParts()
  const report = hostReport.state === 'ready' ? hostReport.report : null
  // A project's own rules can keep the runner scheduled while every global rule is off.
  const anyRuleOn = rules
    ? hasEnabledWorkspaceCleanupRule(rules) || Boolean(report?.nextRunAt)
    : false

  if (!hostScope.available) {
    return <SettingsHostScopeUnavailableNotice />
  }
  if (hostRules.state === 'unsupported' || hostReport.state === 'unsupported') {
    return (
      <p className="px-1 text-sm text-muted-foreground">
        {t(
          'components.settings.workspaceCleanup.unsupportedHost',
          'This host runs an Orca version without automatic cleanup. Update Orca on it to use these settings.'
        )}
      </p>
    )
  }
  if (hostRules.state === 'error') {
    return (
      <p className="px-1 text-sm text-muted-foreground">
        {t(
          'components.settings.workspaceCleanup.rulesLoadFailed',
          "Couldn't load this host's cleanup rules: {{error}}",
          { error: hostRules.message }
        )}{' '}
        <button
          type="button"
          onClick={reload}
          className="underline decoration-muted-foreground/50 underline-offset-4 hover:text-foreground"
        >
          {t('components.settings.workspaceCleanup.retry', 'Try again')}
        </button>
      </p>
    )
  }
  if (!rules || (botRuleOnly && !supportsBotWorkspaces)) {
    return null
  }
  const currentRules = rules

  const toggleRule = (key: WorkspaceCleanupRuleKey): void => {
    const enabled = !currentRules[key].enabled
    void flow
      .applyChange({
        buildNext: (latest) => setWorkspaceCleanupRuleEnabled(latest, key, enabled),
        request: () => (enabled ? { kind: 'enable', ruleTitle: search[key].title } : null),
        pendingKey: key,
        initialPhase: enabled ? 'checking' : 'saving'
      })
      .then((outcome) => flow.settleFocus(key, outcome))
  }

  const showManual = matchesSettingsSearch(query, [search.review])
  const showRuleRows = matchesSettingsSearch(query, [
    search.merged,
    search.unchanged,
    search.inactive,
    search.automationRuns,
    search.orchestrationWorkers
  ])
  const showProtection = matchesSettingsSearch(query, [search.keepIgnoredFiles])
  const showStatus = matchesSettingsSearch(query, [search.status])
  const showDeletedGroups = matchesSettingsSearch(query, [search.deletedGroups])
  const showActivity = matchesSettingsSearch(query, [search.activity])

  const ruleRows = (
    <WorkspaceCleanupRuleRows
      rules={currentRules}
      botRule={botRuleOnly ? 'only' : 'hidden'}
      matches={matches}
      previewRule={rulePreviews}
      flushAdvanced
      operation={flow.operation}
      inactiveDraftKey={flow.unsavedChanges}
      onToggle={toggleRule}
      onChange={(change) =>
        void flow.applyChange({
          buildNext: change,
          request: () => ({ kind: 'change', ruleTitle: search.inactive.title }),
          pendingKey: 'inactive'
        })
      }
    />
  )
  const changeDialog = <WorkspaceCleanupRuleChangeDialog {...flow.dialogProps} />

  if (botRuleOnly) {
    return (
      <>
        <SettingsGroup>{ruleRows}</SettingsGroup>
        {changeDialog}
      </>
    )
  }
  const searching = query.trim() !== ''
  const showAutomatic = !searching || showManual || showRuleRows || showProtection || showStatus
  return (
    <>
      {showAutomatic ? (
        <CleanupFold
          title={t('cleanupPage.workspaces.title', 'Workspace cleanup')}
          description={t(
            'cleanupPage.workspaces.description',
            'Delete workspaces by hand, or by rules that check for unsaved work first.'
          )}
          forceOpen={searching}
        >
          {showManual ? <WorkspaceCleanupManualSection /> : null}
          <WorkspaceCleanupAutomaticSection
            anyRuleOn={anyRuleOn}
            report={report}
            readAt={hostReport.state === 'ready' ? hostReport.readAt : 0}
            cleaningUp={cleaningUp}
            onCleanUpNow={() => void cleanUpNow()}
            showRules={showRuleRows}
          >
            {ruleRows}
          </WorkspaceCleanupAutomaticSection>
          {showProtection ? (
            <WorkspaceCleanupProtectionSection
              keepIgnoredFiles={currentRules.keepWhen === 'any-local-files'}
              disabled={flow.busy}
              onToggleKeepIgnoredFiles={() => {
                const keepIgnored = currentRules.keepWhen !== 'any-local-files'
                void flow.applyChange({
                  buildNext: (latest) => ({
                    ...latest,
                    keepWhen: keepIgnored ? 'any-local-files' : 'uncommitted'
                  }),
                  // Keeping more can only delete less; letting ignored files go asks first.
                  request: () =>
                    keepIgnored
                      ? null
                      : { kind: 'disable-ignored-files', ruleTitle: search.keepIgnoredFiles.title }
                })
              }}
            />
          ) : null}
        </CleanupFold>
      ) : null}
      {showActivity || showDeletedGroups ? (
        <CleanupFold
          title={t('cleanupPage.records.title', 'Cleanup history')}
          description={t(
            'cleanupPage.records.description',
            'What was cleaned up, what was kept, and why.'
          )}
          forceOpen={searching}
        >
          {showActivity ? <WorkspaceCleanupActivitySection hostReport={hostReport} /> : null}
          {showDeletedGroups ? <WorkspaceCleanupDeletedGroups owner={owner} /> : null}
        </CleanupFold>
      ) : null}
      {changeDialog}
    </>
  )
}
