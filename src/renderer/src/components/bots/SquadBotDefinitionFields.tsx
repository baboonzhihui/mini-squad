import { useState } from 'react'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { withoutSupersededAgents } from '../../../../shared/agent-launch/catalog/superseded-agents'
import { isTuiAgentEnabled } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import { BOT_NAME_MAX_LENGTH, type BotAgent } from '../../../../shared/bot-types'
import {
  SQUAD_BOT_LIMITS,
  type SquadBotDefinition
} from '../../../../shared/bots/squad-bot-definition'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { botAgentLabel } from './bot-presentation'
import { parseSkillNames } from './squad-manager-cards'
import { useBotAgentMenu } from './use-bot-agent-choices'

function Field({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <label className="block min-w-0 space-y-1">
      <span className="text-2xs text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

const LONG_FIELDS = [
  ['purpose', '定位', '一句话说明它负责什么'],
  ['does', '职责', '具体做哪些事'],
  ['watches', '关注', '留意群里的哪些消息（可不填）'],
  ['reports', '汇报', '在哪里汇报什么（可不填）']
] as const

type OptionalField = 'watches' | 'does' | 'reports' | 'model'

function withField(bot: SquadBotDefinition, key: OptionalField, value: string): SquadBotDefinition {
  const next = { ...bot }
  if (value) {
    next[key] = value
  } else {
    delete next[key]
  }
  return next
}

/** A new bot as the owner may edit it before it is made. */
export function SquadBotDefinitionFields({
  bot,
  disabled,
  onChange
}: {
  bot: SquadBotDefinition
  disabled: boolean
  onChange: (bot: SquadBotDefinition) => void
}): React.JSX.Element {
  const [skills, setSkills] = useState(() => bot.skills.join(', '))
  const menu = useBotAgentMenu(LOCAL_EXECUTION_HOST_ID, true, undefined, true)
  const available = withoutSupersededAgents(
    menu.choices,
    (agent) => agent,
    () => true
  )
  const currentAvailable = menu.model.state === 'loading' || available.includes(bot.agent)
  const currentDisabled = !isTuiAgentEnabled(bot.agent, menu.disabledAgents)
  const set = (key: OptionalField, value: string): void => onChange(withField(bot, key, value))
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-3">
        <Field label="名称">
          <Input
            value={bot.name}
            maxLength={BOT_NAME_MAX_LENGTH}
            disabled={disabled}
            onChange={(event) => onChange({ ...bot, name: event.target.value })}
          />
        </Field>
        <Field label="引擎">
          <Select
            value={bot.agent}
            disabled={disabled || menu.model.state === 'loading'}
            onValueChange={(value) => {
              const agent = available.find((entry: BotAgent) => entry === value)
              if (agent && agent !== bot.agent) {
                const { model: _model, ...rest } = bot
                onChange({ ...rest, agent })
              }
            }}
          >
            <SelectTrigger className="w-full" aria-label="引擎">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {!currentAvailable ? (
                <SelectItem key={bot.agent} value={bot.agent} disabled>
                  {botAgentLabel(bot.agent)}（{currentDisabled ? '已停用' : '不可用'}）
                </SelectItem>
              ) : null}
              {available.map((agent) => (
                <SelectItem key={agent} value={agent}>
                  {botAgentLabel(agent)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {!currentAvailable ? (
            <p className="text-2xs text-status-warning-text">
              {currentDisabled ? '该引擎已停用，请重选可用引擎' : '该引擎当前不可用，请重选'}
            </p>
          ) : null}
        </Field>
        <Field label="模型">
          <Input
            value={bot.model ?? ''}
            maxLength={SQUAD_BOT_LIMITS.model}
            disabled={disabled}
            placeholder="引擎默认"
            onChange={(event) => set('model', event.target.value)}
          />
        </Field>
      </div>
      {LONG_FIELDS.map(([key, label, placeholder]) => (
        <Field key={key} label={label}>
          <Textarea
            rows={2}
            className="field-sizing-content max-h-40 min-h-0 resize-none"
            value={bot[key] ?? ''}
            maxLength={SQUAD_BOT_LIMITS[key]}
            disabled={disabled}
            placeholder={placeholder}
            onChange={(event) => {
              // Each is one line of SOUL.md.
              const value = event.target.value.replace(/\n/g, ' ')
              if (key === 'purpose') {
                onChange({ ...bot, purpose: value })
              } else {
                set(key, value)
              }
            }}
          />
        </Field>
      ))}
      <Field label="技能（小写英文名，用逗号分隔）">
        <Input
          value={skills}
          disabled={disabled}
          placeholder="status-brief"
          onChange={(event) => {
            setSkills(event.target.value)
            onChange({ ...bot, skills: parseSkillNames(event.target.value) })
          }}
        />
      </Field>
    </div>
  )
}
