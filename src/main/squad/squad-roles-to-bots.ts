// Turns the role templates of earlier releases into bots, once: a bot is the only copy of a role now.
import { join } from 'node:path'
import { mkdir, readFile } from 'node:fs/promises'
import * as z from 'zod'
import type { Bot, BotAgent } from '../../shared/bot-types'
import type { SquadBotDefinition } from '../../shared/bots/squad-bot-definition'
import type { SquadTemplatesConverted } from '../../shared/bots/squad-manager'
import type { SquadRoleProfile } from '../../shared/bots/squad-role-profile'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { durableWriteTempPath, writeFileDurable } from '../filesystem/durable-file-write'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { createSquadBot } from './squad-bot-create'
import { resolveSquadManagerEngines } from './squad-manager-session'
import { readSquadRoleTemplates, type SquadRoleTemplate } from './squad-role-library'

const RecordSchema = lazyZodSchema(() =>
  z.object({
    /** Template ids already handled, so an interrupted run never makes one twice. */
    handled: z.array(z.string()),
    created: z.array(z.string()),
    kept: z.array(z.string()),
    doneAt: z.number().optional()
  })
)
type ConversionRecord = z.infer<typeof RecordSchema>

export type RolesToBotsDeps = {
  bots: () => readonly Pick<Bot, 'name' | 'handle' | 'templateId'>[]
  templates: () => Promise<SquadRoleTemplate[]>
  /** Engines that can start here, the default first. */
  engines: () => Promise<readonly BotAgent[]>
  create: (bot: SquadBotDefinition, from: { templateId?: string; notes?: string }) => Promise<void>
  read: () => Promise<string | null>
  write: (text: string) => Promise<void>
  now: () => number
}

function playedBy(role: SquadRoleProfile, bots: ReturnType<RolesToBotsDeps['bots']>): boolean {
  const names = [role.name.toLowerCase(), role.handle.toLowerCase()]
  return bots.some(
    (bot) =>
      bot.templateId === role.id ||
      names.includes(bot.name.toLowerCase()) ||
      (bot.handle !== undefined && names.includes(bot.handle.toLowerCase()))
  )
}

export function squadRoleBot(
  { role }: SquadRoleTemplate,
  engines: readonly BotAgent[]
): SquadBotDefinition {
  return {
    name: role.name,
    handle: role.handle,
    purpose: role.purpose,
    ...(role.watches ? { watches: role.watches } : {}),
    ...(role.does ? { does: role.does } : {}),
    ...(role.reports ? { reports: role.reports } : {}),
    skills: role.skills,
    agent:
      engines.length === 0 || engines.includes(role.defaultAgent) ? role.defaultAgent : engines[0],
    ...(role.defaultModel && (engines.length === 0 || engines.includes(role.defaultAgent))
      ? { model: role.defaultModel }
      : {}),
    ...(role.mascot ? { mascot: role.mascot } : {})
  }
}

function parseRecord(text: string | null): ConversionRecord {
  try {
    const parsed = text === null ? null : RecordSchema.safeParse(JSON.parse(text))
    if (parsed?.success) {
      return parsed.data
    }
  } catch {
    // An unreadable record starts again; bots already made are matched by name.
  }
  return { handled: [], created: [], kept: [] }
}

/** Makes a bot for every role no bot plays yet. A bot that plays one keeps its own words. */
export async function convertSquadRoles(
  deps: RolesToBotsDeps
): Promise<SquadTemplatesConverted | null> {
  let record = parseRecord(await deps.read())
  if (record.doneAt === undefined) {
    const templates = await deps.templates()
    const save = (next: ConversionRecord) => {
      record = next
      return deps.write(`${JSON.stringify(next, null, 2)}\n`)
    }
    // A new install has nothing to turn into bots.
    if (deps.bots().length === 0 && !templates.some((entry) => entry.edited)) {
      await save({ ...record, doneAt: deps.now() })
      return null
    }
    const engines = await deps.engines()
    for (const template of templates) {
      const { role } = template
      if (record.handled.includes(role.id)) {
        continue
      }
      const handled = [...record.handled, role.id]
      if (playedBy(role, deps.bots())) {
        const kept = template.edited ? [...record.kept, role.name] : record.kept
        await save({ ...record, handled, kept })
        continue
      }
      await deps.create(squadRoleBot(template, engines), {
        ...(role.source === 'builtin' ? { templateId: role.id } : {}),
        ...(role.body ? { notes: role.body } : {})
      })
      await save({ ...record, handled, created: [...record.created, role.name] })
    }
    await save({ ...record, doneAt: deps.now() })
  }
  return record.created.length + record.kept.length > 0
    ? { at: record.doneAt ?? deps.now(), created: record.created, kept: record.kept }
    : null
}

const recordFolder = () => join(getProfileUserDataPath(), 'mini-squad')
const recordPath = () => join(recordFolder(), 'roles-to-bots.json')

export async function readyEngines(runtime: OrcaRuntimeService): Promise<BotAgent[]> {
  const { agents, defaultAgent } = await resolveSquadManagerEngines(runtime)
  return defaultAgent ? [defaultAgent, ...agents.filter((agent) => agent !== defaultAgent)] : agents
}

const conversions = new WeakMap<OrcaRuntimeService, Promise<SquadTemplatesConverted | null>>()

/** Runs at start once bots are on; a failure is tried again on the scheduler's next tick. */
export async function squadRolesToBots(
  runtime: OrcaRuntimeService
): Promise<SquadTemplatesConverted | null> {
  const running = conversions.get(runtime)
  if (running) {
    return running
  }
  if (!runtime.bots.enabled()) {
    return null
  }
  // Without its store every host looks like a new install.
  runtime.requireStore()
  const conversion = convertSquadRoles({
    bots: () => runtime.bots.list(),
    templates: () => readSquadRoleTemplates(),
    engines: () => readyEngines(runtime),
    create: async (bot, from) => {
      await createSquadBot(runtime, bot, from)
    },
    read: () => readFile(recordPath(), 'utf8').catch(() => null),
    write: async (text) => {
      await mkdir(recordFolder(), { recursive: true })
      await writeFileDurable(durableWriteTempPath(recordPath()), recordPath(), text)
    },
    now: Date.now
  })
  conversions.set(runtime, conversion)
  conversion.catch(() => conversions.delete(runtime))
  return conversion
}

/** The common roles, for a computer with no bots yet; a role some bot already plays is left out. */
export async function addCommonSquadBots(runtime: OrcaRuntimeService): Promise<string[]> {
  runtime.bots.assertEnabled()
  const engines = await readyEngines(runtime)
  const created: string[] = []
  for (const template of await readSquadRoleTemplates()) {
    if (template.role.source === 'builtin' && !playedBy(template.role, runtime.bots.list())) {
      await createSquadBot(runtime, squadRoleBot(template, engines), {
        templateId: template.role.id
      })
      created.push(template.role.name)
    }
  }
  return created
}
