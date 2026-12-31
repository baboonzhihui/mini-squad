import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  WORKSPACE_CLEANUP_INACTIVE_ACTIONS,
  WORKSPACE_CLEANUP_KEEP_WHEN_VALUES,
  WORKSPACE_CLEANUP_POLICY_MAX_DAYS,
  WORKSPACE_CLEANUP_POLICY_MIN_DAYS
} from '../../workspace-cleanup/workspace-cleanup-policy'
import {
  BOT_GROUP_CLEANUP_MAX_DAYS,
  BOT_GROUP_CLEANUP_MIN_DAYS
} from '../../bots/bot-group-cleanup-policy'

const CleanupDays = lazyZodSchema(() =>
  z.number().int().min(WORKSPACE_CLEANUP_POLICY_MIN_DAYS).max(WORKSPACE_CLEANUP_POLICY_MAX_DAYS)
)

const GroupCleanupRuleParam = lazyZodSchema(() =>
  z
    .object({
      enabled: z.boolean(),
      afterDays: z.number().int().min(BOT_GROUP_CLEANUP_MIN_DAYS).max(BOT_GROUP_CLEANUP_MAX_DAYS)
    })
    .strict()
)

export const BotGroupCleanupPolicyParam = lazyZodSchema(() =>
  z
    .object({
      autoArchive: GroupCleanupRuleParam.optional(),
      autoDelete: GroupCleanupRuleParam.optional()
    })
    .strict()
)

// Whole rule sets only: a client writes back every rule it read. `botWorkspaces` stays optional so
// older paired clients sending the 5-rule shape still succeed without resetting the host's opt-out.
export const WorkspaceCleanupRulesParam = lazyZodSchema(() =>
  z
    .object({
      botWorkspaces: z.object({ enabled: z.boolean() }).strict().optional(),
      merged: z.object({ enabled: z.boolean() }).strict(),
      unchanged: z.object({ enabled: z.boolean(), afterDays: CleanupDays }).strict(),
      inactive: z
        .object({
          enabled: z.boolean(),
          afterDays: CleanupDays,
          action: z.enum(WORKSPACE_CLEANUP_INACTIVE_ACTIONS)
        })
        .strict(),
      automationRuns: z.object({ enabled: z.boolean() }).strict(),
      orchestrationWorkers: z.object({ enabled: z.boolean() }).strict(),
      keepWhen: z.enum(WORKSPACE_CLEANUP_KEEP_WHEN_VALUES)
    })
    .strict()
)

/** Null clears the project override so it inherits the host's rules again. */
export const RepoWorkspaceCleanupPolicyParam = lazyZodSchema(() =>
  z
    .discriminatedUnion('mode', [
      z.object({ mode: z.literal('off') }).strict(),
      z.object({ mode: z.literal('custom'), rules: WorkspaceCleanupRulesParam }).strict()
    ])
    .nullable()
)
