import { randomUUID } from 'node:crypto'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import {
  getDefaultWorkspaceCleanupRules,
  type WorkspaceCleanupRepoOverride,
  type WorkspaceCleanupRules
} from '../../../shared/workspace-cleanup/workspace-cleanup-policy'
import {
  botGroupCleanupPolicyKey,
  isBotGroupCleanupEnabled,
  runBotGroupCleanupPassSafe
} from '../../bots/bot-group-cleanup-pass'
import type {
  WorkspaceCleanupPreview,
  WorkspaceCleanupReport,
  WorkspaceCleanupRun,
  WorkspaceCleanupRunRow,
  WorkspaceCleanupRunTrigger
} from '../../../shared/workspace-cleanup/workspace-cleanup-run'
import { summarizeWorkspaceCleanupRun } from './workspace-cleanup-run-summary'
import { readWorkspaceCleanupRunHistory } from './workspace-cleanup-run-history'
import {
  createWorkspaceCleanupRunRecorder,
  evaluateWorkspaceCleanupPass,
  hasNewCleanupEntry,
  isWorkspaceCleanupRulesChangeEvent,
  listEnabledWorkspaceCleanupRules,
  resolveWorkspaceCleanupPreviewInput,
  type DecidedCleanupWorkspace
} from './workspace-cleanup-enabled-rules'
import type { BotAutomationIndex } from './workspace-cleanup-bot-automation-index'
import { ChatHistorySweepSchedule } from './chat-history/chat-history-sweep-schedule'
import { OldOrcaChats } from './chat-history/old-orca-chats'
import { runWithGitCause } from '../../observability/git-operation-cause'
import type { WorkspaceCleanupGitEvidencePass } from '../../ipc/workspace-cleanup/workspace-cleanup-git-evidence-reuse'
import { WorkspaceCleanupProgress } from './workspace-cleanup-progress'
import { RUNNER_GIT_CAUSE, runWorkspaceCleanupRemovals } from './workspace-cleanup-runner-pass'
import {
  deferStartupRun,
  reportedWorkspaceCleanupNextRunAt,
  reusesEvidence,
  SETTINGS_DEBOUNCE_MS,
  STARTUP_DELAY_MS
} from './workspace-cleanup-run-schedule'

export type WorkspaceCleanupRunnerDeps = {
  runtime: OrcaRuntimeService
  store: RuntimeStore
  /** Profile storage directory: the run history and space-analysis sidecars live here. */
  historyDirectory: string
}

/** Applies the user's cleanup rules to the workspaces this process owns, one run at a time. */
export class WorkspaceCleanupRunner {
  private current: Promise<WorkspaceCleanupRun> | null = null
  private currentTrigger: WorkspaceCleanupRunTrigger | null = null
  private reportedRunning = false
  private timer: ReturnType<typeof setTimeout> | null = null
  private nextRunAt: number | null = null
  private nextTrigger: WorkspaceCleanupRunTrigger | null = null
  private enabledRules = new Set<string>()
  private groupCleanupKey = ''
  readonly oldOrcaChats: OldOrcaChats
  private unsubscribe: (() => void) | null = null
  private readonly abort = new AbortController()
  private readonly progress: WorkspaceCleanupProgress
  private readonly chatHistory: ChatHistorySweepSchedule
  private readonly recordRun: (
    run: WorkspaceCleanupRun,
    allRows?: readonly WorkspaceCleanupRunRow[]
  ) => Promise<boolean>

  constructor(private readonly deps: WorkspaceCleanupRunnerDeps) {
    this.progress = new WorkspaceCleanupProgress(deps.historyDirectory, this.abort.signal)
    this.chatHistory = new ChatHistorySweepSchedule(deps.store, this.abort.signal)
    this.oldOrcaChats = new OldOrcaChats(deps.store, this.abort.signal, this.chatHistory)
    this.recordRun = createWorkspaceCleanupRunRecorder(deps.store, deps.historyDirectory)
  }

  start(): void {
    if (this.unsubscribe) {
      return
    }
    this.enabledRules = listEnabledWorkspaceCleanupRules(this.deps.store)
    this.groupCleanupKey = botGroupCleanupPolicyKey(this.deps.store)
    this.oldOrcaChats.rememberEnabledParts()
    this.unsubscribe = this.deps.runtime.onClientEvent(
      (event) => {
        if (isWorkspaceCleanupRulesChangeEvent(event)) {
          this.noteRulesChanged()
        }
      },
      // Counting as a consumer would turn on per-chunk terminal output scanning on headless hosts.
      { consumesTerminalSideEffects: false }
    )
    this.schedule(STARTUP_DELAY_MS, 'startup')
    // Only the untouched startup timer moves: a rules change or a run asked for meanwhile wins.
    void deferStartupRun(this.deps.historyDirectory, this.progress.load(), (delayMs) => {
      if (this.timer && this.nextTrigger === 'startup') {
        this.schedule(delayMs, 'startup')
      }
    })
  }

  stop(): void {
    this.unsubscribe?.()
    this.unsubscribe = null
    clearTimeout(this.timer ?? undefined)
    this.timer = null
    this.nextRunAt = null
    this.abort.abort()
  }

  isRunning(): boolean {
    return this.current !== null
  }

  /** Runs now, or joins a run already going that reads fresh: runs never overlap. */
  async runNow(
    trigger: Extract<WorkspaceCleanupRunTrigger, 'run-now' | 'cli'>
  ): Promise<WorkspaceCleanupRun> {
    while (this.current && this.currentTrigger && reusesEvidence(this.currentTrigger)) {
      await this.current.catch(() => undefined)
    }
    return this.current ?? this.track(this.execute(trigger), trigger)
  }

  /** What a run would do now, removing nothing; `rules` previews global rules and `repoOverride` previews one project's policy. */
  async preview(
    rules?: unknown,
    repoOverride?: { repoId: string; policy: unknown }
  ): Promise<WorkspaceCleanupPreview> {
    const input = resolveWorkspaceCleanupPreviewInput(this.deps.store, rules, repoOverride)
    const evaluatedAt = Date.now()
    const decided = await this.evaluate(
      input.rules,
      evaluatedAt,
      undefined,
      undefined,
      input.repoOverride
    )
    return {
      evaluatedAt,
      rows: decided.map(({ workspace, ref, evaluation }) => ({
        ...ref,
        ...(workspace.folderSiblings.length > 1
          ? { folderKey: workspace.localFolderKey ?? workspace.folderSiblings[0] }
          : {}),
        evaluation
      }))
    }
  }

  async report(): Promise<WorkspaceCleanupReport> {
    const runs = await readWorkspaceCleanupRunHistory(this.deps.historyDirectory)
    const running = this.isRunning()
    if (running) {
      this.reportedRunning = true
    }
    return {
      runs,
      running,
      nextRunAt: reportedWorkspaceCleanupNextRunAt({
        nextRunAt: this.nextRunAt,
        nextTrigger: this.nextTrigger,
        rulesOn: this.enabledRules.size > 0 || isBotGroupCleanupEnabled(this.deps.store),
        chatHistoryOn: this.oldOrcaChats.cleanupEnabled,
        chatHistoryDueAt: () => this.chatHistory.hourlyDueAt()
      })
    }
  }

  private globalRules(): WorkspaceCleanupRules {
    return this.deps.store.getSettings().workspaceCleanupPolicy ?? getDefaultWorkspaceCleanupRules()
  }

  private schedule(delayMs: number, trigger: WorkspaceCleanupRunTrigger): void {
    clearTimeout(this.timer ?? undefined)
    this.nextRunAt = Date.now() + delayMs
    this.nextTrigger = trigger
    this.timer = setTimeout(() => {
      this.timer = null
      void this.runScheduled(trigger)
    }, delayMs)
    this.timer.unref?.()
  }

  private async runScheduled(trigger: WorkspaceCleanupRunTrigger): Promise<void> {
    let ranMs = 0
    try {
      // A run already going may have read the rules before the change that scheduled this one.
      await this.current?.catch(() => undefined)
      // Off by default: with nothing due, a scheduled run costs nothing and leaves no record.
      if (
        this.unsubscribe &&
        (this.enabledRules.size > 0 ||
          this.chatHistory.isDue(trigger, Date.now()) ||
          isBotGroupCleanupEnabled(this.deps.store))
      ) {
        ranMs = await this.progress.measureRun(
          () => this.current ?? this.track(this.execute(trigger), trigger)
        )
      }
    } catch (error) {
      console.error('[workspace-cleanup] Scheduled run failed', error)
    } finally {
      // A rule change during this run already queued its own run; don't push it out an hour.
      if (this.unsubscribe && !this.timer) {
        this.schedule(this.progress.nextDelayMs(ranMs), 'hourly')
      }
    }
  }

  private noteRulesChanged(): void {
    const previous = this.enabledRules
    this.enabledRules = listEnabledWorkspaceCleanupRules(this.deps.store)
    const previousGroupKey = this.groupCleanupKey
    this.groupCleanupKey = botGroupCleanupPolicyKey(this.deps.store)
    const newChatHistoryParts = this.oldOrcaChats.hasNewEnabledParts()
    if (
      hasNewCleanupEntry(this.enabledRules, previous) ||
      newChatHistoryParts ||
      (isBotGroupCleanupEnabled(this.deps.store) && this.groupCleanupKey !== previousGroupKey)
    ) {
      this.schedule(SETTINGS_DEBOUNCE_MS, 'settings')
    }
  }

  private track(
    run: Promise<WorkspaceCleanupRun>,
    trigger: WorkspaceCleanupRunTrigger
  ): Promise<WorkspaceCleanupRun> {
    this.current = run
    this.currentTrigger = trigger
    this.reportedRunning = false
    void run.finally(() => {
      if (this.current === run) {
        this.current = null
        this.reportedRunning = false
      }
    })
    return run
  }

  private evaluate(
    globalRules: WorkspaceCleanupRules,
    now: number,
    readAutomationIndex?: () => BotAutomationIndex,
    gitEvidenceReuse?: WorkspaceCleanupGitEvidencePass,
    repoOverride?: WorkspaceCleanupRepoOverride
  ): Promise<DecidedCleanupWorkspace[]> {
    return runWithGitCause(RUNNER_GIT_CAUSE, undefined, () =>
      evaluateWorkspaceCleanupPass({
        store: this.deps.store,
        runtime: this.deps.runtime,
        historyDirectory: this.deps.historyDirectory,
        globalRules,
        now,
        reviewNow: () => Date.now(),
        readAutomationIndex,
        gitEvidenceReuse,
        repoOverride,
        signal: this.abort.signal
      })
    )
  }

  private async execute(trigger: WorkspaceCleanupRunTrigger): Promise<WorkspaceCleanupRun> {
    const startedAt = Date.now()
    const { rows, error } = await runWorkspaceCleanupRemovals({
      runtime: this.deps.runtime,
      store: this.deps.store,
      progress: this.progress,
      trigger,
      startedAt,
      hasEnabledRules: this.enabledRules.size > 0,
      globalRules: () => this.globalRules(),
      evaluate: (rules, now, readIndex, pass) => this.evaluate(rules, now, readIndex, pass),
      signal: this.abort.signal
    })
    const stopped = this.abort.signal.aborted
    // After removals, so this run's deleted workspaces are gone from disk; a rule failure doesn't block it.
    const sweep = stopped ? {} : await this.chatHistory.sweepIfDue(trigger, startedAt)
    const groupError = stopped
      ? undefined
      : await runBotGroupCleanupPassSafe({
          ...this.deps,
          now: startedAt,
          signal: this.abort.signal
        })
    const run = summarizeWorkspaceCleanupRun({
      id: randomUUID(),
      trigger,
      startedAt,
      finishedAt: Date.now(),
      rows,
      chatHistory: sweep.chatHistory,
      error: [error, sweep.error, groupError].filter(Boolean).join('\n') || undefined
    })
    if (!stopped || run.counts.removed > 0 || run.counts.archived > 0) {
      this.progress.noteRun(run)
      // Clear `current` atomically before notifying so no late `report()` can return `running: true` without a finish event.
      const shouldNotify = (await this.recordRun(run, rows)) || this.reportedRunning
      this.current = null
      this.reportedRunning = false
      if (shouldNotify) {
        const { rows: _rows, ...summary } = run
        this.deps.runtime.notifyWorkspaceCleanupRunFinished(summary)
      }
    }
    return run
  }
}
