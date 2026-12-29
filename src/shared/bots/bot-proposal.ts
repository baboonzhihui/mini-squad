import { lazyZodSchema } from '../schema/lazy-zod-schema'
// A new bot, proposed before it exists: by a template or by a bot's
// `orca bot create --offer` card. The prefilled New bot dialog edits one, and bots.create makes it.
import * as z from 'zod'
import type {
  AgentJournalItemBody,
  AgentJournalPlainStatusItem
} from '../agent-session/journal/agent-session-journal-types'
import type { BotCreateParams } from '../rpc-contract/bots-params'
import { isBotMascotId, mascotAvatar } from '../bot-avatar'
import { BOT_AGENTS, type Bot, type BotAgent, BotNameSchema } from '../bot-types'
import { tuiAgentDisplayName } from '../agent-launch/catalog/tui-agent-display-names'
import { BotLaunchSchema, type BotLaunch } from './bot-launch'
import {
  BOT_CONNECTOR_NAMES,
  type BotTemplate,
  botTemplate,
  isLegacyBotTemplateId
} from './bot-templates'
import { HANDED_WORKSPACES_MAX, HandedWorkspaceSchema } from './bot-made-for-workspaces'
import { RuntimeHostDescriptorSchema } from '../remote-runtime/host-status/runtime-host-descriptor'

const line = (max: number) => z.string().trim().min(1).max(max)

export const BOT_PURPOSE_MAX_LENGTH = 1000
// Hosts before the 1,000 limit refuse more with a schema error naming this one.
const OLDER_HOST_PURPOSE_MAX_LENGTH = 200

/** Whether a host refused a create only because it is older and checks the earlier 200 limit. */
export function refusedForOlderHostPurposeLimit(
  code: string | undefined,
  message: string,
  purpose: string | undefined
): boolean {
  return (
    code === 'invalid_argument' &&
    (purpose?.length ?? 0) > OLDER_HOST_PURPOSE_MAX_LENGTH &&
    message.includes(`<=${OLDER_HOST_PURPOSE_MAX_LENGTH}`)
  )
}

/** What goes into the new bot's SOUL.md. */
export const BotProposalSeedSchema = z.object({
  /** One sentence: what the bot is for. SOUL.md's first paragraph, so `bot list` shows it. */
  purpose: line(BOT_PURPOSE_MAX_LENGTH),
  watches: line(300).optional(),
  does: line(500).optional(),
  /** Where and how often it reports ("Here, weekday mornings"). */
  reports: line(200).optional(),
  /** Automations it should set up once its owner agrees ("Weekdays 9:00: triage new relay issues"). */
  automations: z.array(line(200)).max(3).optional(),
  /** A built-in template's id; an id this build doesn't know shows no "From" line. */
  templateId: z.string().max(64).optional()
})

export type BotProposalSeed = z.infer<typeof BotProposalSeedSchema>

export const BotOfferDestinationSchema = lazyZodSchema(() =>
  RuntimeHostDescriptorSchema.pick({ installationId: true }).extend({
    version: z.literal(1),
    label: z.string().min(1)
  })
)

export type BotOfferDestination = z.infer<typeof BotOfferDestinationSchema>

export const BotProposalSchema = lazyZodSchema(() =>
  BotProposalSeedSchema.extend({
    name: BotNameSchema,
    /** A mascot id; absent, the new bot gets a random one. */
    mascot: z.string().refine(isBotMascotId).optional(),
    /** Workspaces it is made for: its first turn offers to take them over. */
    worktrees: z.array(HandedWorkspaceSchema).max(HANDED_WORKSPACES_MAX).optional(),
    /** The agent a bot's card asks for (`--agent`); absent, the card makes it on its proposer's. */
    agent: z.enum(BOT_AGENTS).optional(),
    launch: BotLaunchSchema.optional(),
    destination: BotOfferDestinationSchema.optional()
  })
)

export type BotProposal = z.infer<typeof BotProposalSchema>

/** A template as a proposal, for the owner to edit before creating. */
export function templateProposal(
  template: BotTemplate,
  overrides: Partial<BotProposal> = {}
): BotProposal {
  return {
    name: template.name,
    mascot: template.mascot,
    purpose: template.line,
    watches: template.watches,
    does: template.does,
    reports: template.reports,
    templateId: template.id,
    ...overrides
  }
}

export function proposalSeed({
  purpose,
  watches,
  does,
  reports,
  automations,
  templateId
}: BotProposalSeed): BotProposalSeed {
  return {
    purpose,
    ...(watches ? { watches } : {}),
    ...(does ? { does } : {}),
    ...(reports ? { reports } : {}),
    ...(automations?.length ? { automations } : {}),
    ...(templateId ? { templateId } : {})
  }
}

/** Where the bot is made: whether that host applies template packages (`bots.templates.v2`), and the
 *  template skills the owner kept (absent: all of them). */
export type ProposalCreateTarget = {
  templatePackages: boolean
  skills?: readonly string[]
  /** The template's name as this client shows it, when it proposed the bot's name in that language. */
  templateNameShown?: string
  /** From a bot's card: that card. */
  fromOffer?: BotCreateParams['fromOffer']
}

/** The one bots.create request every proposal makes. An older host gets the seed only, and a templateId
 *  only if its enum has it (any other would fail the whole create). */
export function proposalCreateParams(
  proposal: BotProposal,
  agent: BotAgent,
  target: ProposalCreateTarget
): BotCreateParams {
  const template = botTemplate(proposal.templateId)
  const keepId =
    !proposal.templateId || target.templatePackages || isLegacyBotTemplateId(proposal.templateId)
  const seed = proposalSeed(keepId ? proposal : { ...proposal, templateId: undefined })
  return {
    name: proposal.name.trim(),
    agent,
    ...(agent === proposal.agent && proposal.launch ? { launch: proposal.launch } : {}),
    ...(proposal.mascot && isBotMascotId(proposal.mascot)
      ? { avatar: mascotAvatar(proposal.mascot) }
      : {}),
    ...(proposal.worktrees?.length ? { handOff: proposal.worktrees } : {}),
    seed,
    ...(template && target.templatePackages
      ? { fromTemplate: { id: template.id, skills: [...(target.skills ?? template.skills)] } }
      : {}),
    ...(template && target.templateNameShown
      ? { templateNameShown: target.templateNameShown }
      : {}),
    ...(target.fromOffer ? { fromOffer: target.fromOffer } : {})
  }
}

const oneLine = (text: string, max = 1000): string => {
  const compact = text.replace(/[\p{Cc}\s]+/gu, ' ').trim()
  return compact.length > max ? `${compact.slice(0, max - 1)}…` : compact
}

// Names that keep their capital mid-sentence ("Watches Linear projects", "Watches your Orca workspaces").
const PROPER_NAMES = new Set([...Object.values(BOT_CONNECTOR_NAMES), 'Orca'])
const midSentence = (text: string): string =>
  PROPER_NAMES.has(text.split(' ', 1)[0] ?? '')
    ? text
    : text.charAt(0).toLowerCase() + text.slice(1)
const sentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`)

/** What a template's bot watches, does and reports, as the plain sentences New bot's identity box shows. */
export function proposalIdentity({
  watches,
  does,
  reports
}: Pick<BotProposal, 'watches' | 'does' | 'reports'>): string {
  return [
    watches ? `Watches ${midSentence(oneLine(watches))}` : null,
    does ? oneLine(does) : null,
    reports ? `Reports ${midSentence(oneLine(reports))}` : null
  ]
    .filter((entry): entry is string => entry !== null)
    .map(sentence)
    .join(' ')
}

const READ_ONLY_START =
  '- Change anything (comments, labels, pull requests, posts anywhere but here) until my owner says I can. I start by reading and reporting only.'

const SQUAD_COLLAB_RULES = [
  '- 默认直连所绑定项目的当前分支执行开发与验证，不强制开新分支。',
  '- 当需要与其他成员并行改代码或做高风险重构时，先用内置命令创建临时 worktree 隔离工作，完成后合并回主分支并自动清理（合并阶段由仓库互斥锁自动串行）：`orca squad worktree create --bot <角色名> --task <任务标识>` → 在返回的 `worktreePath` 中完成改动并提交 → `orca squad worktree merge --path <worktreePath>`（若放弃改动则执行 `orca squad worktree cleanup --path <worktreePath>`）。',
  '- 在项目群组中仅通过 `@角色名` 做点对点定向对话与交接，接到要动手的任务先用一句平常话说你打算先做什么（别用固定句式，别复述需求），改完可测试的内容直接交给负责测试的成员验收，做完只写简短结论与关键结果，不贴命令输出和排查过程，禁止无意义全群广播。',
  '- 需求拆解与待办细化规范：由技术经理定方案并拆解需求（群里没有技术经理时由接到需求的成员来做），必须将需求拆分为细粒度的可执行子任务（每个子任务对应单一功能点、接口、组件、校验或测试项，禁止把整项需求合并为单条大待办），并在创建待办时用 `orca bot item add --for bot:<成员名> --title <标题>` 指定责任人（只在标题里写名字不算指派）；已有待办用 `orca bot item reassign <编号> --to bot:<成员名>` 转交。',
  '- 接到多步任务时，先用 `orca bot item add` 建好待办再动手，做完一项更新一项，让用户随时看到进度。',
  '- 每次交接给下游成员时，必须附带完整 6 字段结构化交接摘要：目标、已完成、变更文件、待接力事项、约束与边界、验收标准；细节只写在摘要里，正文不重复。',
  '- 若触发自动交接熔断或存在关键需求歧义，立即停止互踢并向用户汇报待决策项。'
].join('\n')

/** SOUL.md for a bot made from a proposal: the purpose first, then how it works; it starts read-only. */
export function proposalSoul(
  name: string,
  seed: BotProposalSeed,
  options: { squad?: boolean } = {}
): string {
  const template = botTemplate(seed.templateId)
  const isSquadTemplate = options.squad === true || Boolean(seed.templateId?.startsWith('squad-'))
  const how = [
    seed.watches ? `- Watches: ${oneLine(seed.watches, 300)}` : null,
    seed.does ? `- Does: ${oneLine(seed.does, 500)}` : null,
    seed.reports ? `- Reports: ${oneLine(seed.reports, 200)}` : null,
    seed.automations?.length
      ? `- Automations to set up once my owner agrees: ${seed.automations
          .map((entry) => oneLine(entry, 200))
          .join('; ')}`
      : null,
    template ? `- Started from the ${template.name} template.` : null
  ].filter((entry): entry is string => entry !== null)
  return `${[
    `# ${oneLine(name, 64)}`,
    oneLine(seed.purpose, 1000),
    ...(how.length ? [`## How I work\n\n${how.join('\n')}`] : []),
    ...(isSquadTemplate ? [`## 迷你特战队协作规范\n\n${SQUAD_COLLAB_RULES}`] : []),
    `## Never\n\n${READ_ONLY_START}`
  ].join('\n\n')}\n`
}

// ---- The card a bot shows with `orca bot create --offer` ----

export const BOT_CREATE_OFFER_PRESENTATION = 'bot-create-offer'
export const BOT_CREATE_OFFER_DESTINATION_FRAME_KIND = 'bot-create-offer:destination.v1'

export const BotCreateOfferSchema = lazyZodSchema(() =>
  z.object({
    /** The bot that proposed it. */
    botId: z.string().min(1),
    /** This card's own id: creating from it, directly or through Edit, records the new bot against it. */
    offerId: z.string().min(1),
    proposal: BotProposalSchema,
    offeredAt: z.number()
  })
)

export type BotCreateOfferRecord = z.infer<typeof BotCreateOfferSchema>
export type BotCreateOffer = Omit<BotCreateOfferRecord, 'proposal'> & {
  proposal: Omit<BotProposal, 'destination'>
}

export function botCreateOfferLaunchText(launch: BotLaunch | undefined): string {
  return [launch?.model, launch?.options?.effort].filter(Boolean).join(' · ')
}

export function botCreateOfferRunText({
  agent,
  launch
}: Pick<BotProposal, 'agent' | 'launch'>): string {
  return agent
    ? [tuiAgentDisplayName(agent) ?? agent, botCreateOfferLaunchText(launch)]
        .filter(Boolean)
        .join(' · ')
    : ''
}

/** The line a client that can't draw the card shows instead. */
export function botCreateOfferText(offer: BotCreateOfferRecord, botName: string): string {
  const { name, purpose, worktrees, destination } = offer.proposal
  const takes = worktrees?.length
    ? ` It would take over ${worktrees.map((entry) => entry.name).join(', ')}.`
    : ''
  const setup = botCreateOfferRunText(offer.proposal)
  const runs = setup ? ` It would run on ${setup}.` : ''
  const action = destination
    ? ` Proposed computer: ${destination.label}. Accepting this offer requires remote bot creation support.`
    : ' Create it from New bot in Orca.'
  return `${botName} suggests a new bot, ${name}: ${purpose}${takes}${runs}${action}`
}

/** A card that names its agent goes under its own key: older clients show the line instead. */
export function botCreateOfferBody(
  offer: BotCreateOffer,
  botName: string
): AgentJournalPlainStatusItem &
  ({ botCreateOffer: BotCreateOffer } | { botCreateOfferWithAgent: BotCreateOffer }) {
  return {
    kind: 'status',
    text: botCreateOfferText(offer, botName),
    presentation: BOT_CREATE_OFFER_PRESENTATION,
    ...(offer.proposal.agent ? { botCreateOfferWithAgent: offer } : { botCreateOffer: offer })
  }
}

/** The offer on a journal item, or null when it carries none or one this build can't read. */
export function botCreateOfferOf(body: AgentJournalItemBody): BotCreateOffer | null {
  const offer =
    'botCreateOffer' in body
      ? BotCreateOfferSchema.safeParse(body.botCreateOffer)
      : 'botCreateOfferWithAgent' in body
        ? BotCreateOfferSchema.safeParse(body.botCreateOfferWithAgent)
        : null
  return offer?.success && !offer.data.proposal.destination ? offer.data : null
}

/** Where the card stands: accepted (by its id, on the proposing bot's record, so a rename or an edited
 *  name never loses it), its name taken by a bot that is there now, or open. */
export function botCreateOfferState(
  offer: Pick<BotCreateOffer, 'offerId' | 'proposal'>,
  proposer: Pick<Bot, 'acceptedOffers'>,
  bots: readonly Pick<Bot, 'id' | 'name'>[]
):
  | { kind: 'open' }
  | { kind: 'created'; botId: string }
  | { kind: 'deleted' }
  | { kind: 'nameTaken' } {
  const accepted = proposer.acceptedOffers?.find((entry) => entry.offerId === offer.offerId)
  if (accepted) {
    return bots.some((bot) => bot.id === accepted.botId)
      ? { kind: 'created', botId: accepted.botId }
      : { kind: 'deleted' }
  }
  const wanted = offer.proposal.name.trim().toLowerCase()
  return bots.some((bot) => bot.name.trim().toLowerCase() === wanted)
    ? { kind: 'nameTaken' }
    : { kind: 'open' }
}

/** The proposing bot's record once the owner created a bot from one of its cards. */
export function withAcceptedOffer(
  proposer: Pick<Bot, 'acceptedOffers'>,
  offerId: string,
  botId: string
): NonNullable<Bot['acceptedOffers']> {
  // Never trimmed: it is the only record that the card was accepted, for as long as the card lasts.
  return [...(proposer.acceptedOffers ?? []), { offerId, botId }]
}
