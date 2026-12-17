import React, { useState } from 'react'
import { BookmarkPlus, Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { BOT_AGENTS, BOT_NAME_MAX_LENGTH } from '../../../../shared/bot-types'
import type { Bot } from '../../../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { botAgentLabel } from './bot-presentation'
import type { SquadProposalMember } from './squad-manager-contract'
import {
  parseSquadSkillsText,
  squadBotMatchesReuseRule,
  SQUAD_DOES_MAX_LENGTH,
  SQUAD_HANDLE_MAX_LENGTH,
  SQUAD_PURPOSE_MAX_LENGTH,
  SQUAD_REPORTS_MAX_LENGTH,
  SQUAD_WATCHES_MAX_LENGTH,
  type ProposalMemberErrors
} from './squad-manager-model'

export function SquadProposalMemberRow({
  member,
  memberError,
  disabled,
  existingBots,
  isBuiltinRole,
  canSaveAsTemplate,
  templateSaved,
  templateConflict,
  savingTemplate,
  onPatch,
  onRemove,
  onSaveTemplate
}: {
  member: SquadProposalMember
  memberError?: ProposalMemberErrors
  disabled: boolean
  existingBots: readonly Bot[]
  isBuiltinRole: boolean
  canSaveAsTemplate: boolean
  templateSaved: boolean
  templateConflict: boolean
  savingTemplate: boolean
  onPatch: (patch: Partial<SquadProposalMember>) => void
  onRemove: () => void
  onSaveTemplate: () => void
}): React.JSX.Element {
  const [skillsText, setSkillsText] = useState(() => member.skills.join(', '))
  const localBots = existingBots.filter((bot) => bot.hostId === LOCAL_EXECUTION_HOST_ID)
  const reuseBotId = member.staffing.mode === 'reuse' ? member.staffing.botId : null
  const reuseBot = reuseBotId ? (localBots.find((bot) => bot.id === reuseBotId) ?? null) : null
  const reusableBots = localBots.filter((bot) => squadBotMatchesReuseRule(member, bot))
  const reuseValue = reuseBotId !== null ? `reuse:${reuseBotId}` : 'new'
  const reuseInvalid = reuseBotId !== null && !reusableBots.some((bot) => bot.id === reuseBotId)
  const reuseStatusText =
    reuseBotId === null
      ? '新建 Bot'
      : reuseInvalid
        ? reuseBot
          ? `复用对象：@${reuseBot.name}（与角色模板或成员名称不匹配，请重选）`
          : `复用对象：@${reuseBotId || '未知'}（不存在）`
        : `复用对象：@${reuseBot?.name ?? reuseBotId}`

  const errorLines = [
    memberError?.name,
    memberError?.handle,
    memberError?.duplicateName,
    memberError?.duplicateHandle,
    memberError?.purpose,
    memberError?.skills,
    memberError?.staffing
  ].filter((line, index, all): line is string => Boolean(line) && all.indexOf(line) === index)

  const roleBadge = isBuiltinRole ? '内置角色' : member.customRole ? '行内自定义' : '自定义角色'

  return (
    <div
      className={`space-y-2 rounded-xl border px-3 py-2.5 text-xs ${
        member.selected
          ? 'border-border/70 bg-secondary/45'
          : 'border-border/40 bg-secondary/20 opacity-80'
      }`}
    >
      <div className="flex flex-wrap items-start gap-2">
        <input
          type="checkbox"
          aria-label={`选中成员 ${member.name || member.handle || member.key}`}
          disabled={disabled}
          checked={member.selected}
          onChange={(event) => onPatch({ selected: event.target.checked })}
          className="mt-1.5 accent-primary"
        />

        <label className="flex min-w-[8rem] flex-1 flex-col gap-0.5">
          <span className="text-[10px] text-muted-foreground">名称</span>
          <Input
            density="compact"
            aria-label="成员名称"
            value={member.name}
            maxLength={BOT_NAME_MAX_LENGTH}
            disabled={disabled}
            aria-invalid={Boolean(memberError?.name || memberError?.duplicateName)}
            onChange={(event) => onPatch({ name: event.target.value })}
            placeholder="成员名称"
          />
        </label>

        <label className="flex min-w-[7rem] flex-1 flex-col gap-0.5">
          <span className="text-[10px] text-muted-foreground">@handle</span>
          <span className="flex min-w-0 items-center gap-1">
            <span className="text-xs text-muted-foreground">@</span>
            <Input
              density="compact"
              aria-label="成员 handle"
              value={member.handle}
              maxLength={SQUAD_HANDLE_MAX_LENGTH}
              disabled={disabled}
              aria-invalid={Boolean(memberError?.handle || memberError?.duplicateHandle)}
              onChange={(event) => onPatch({ handle: event.target.value.replace(/^@+/, '') })}
              placeholder="handle"
            />
          </span>
        </label>

        <label className="flex min-w-[7.5rem] flex-col gap-0.5">
          <span className="text-[10px] text-muted-foreground">引擎</span>
          <select
            aria-label="成员引擎"
            disabled={disabled}
            value={member.agent}
            onChange={(event) => {
              const nextAgent = BOT_AGENTS.find((agent) => agent === event.target.value)
              if (nextAgent) {
                onPatch({ agent: nextAgent })
              }
            }}
            className="h-8 rounded-lg border border-border bg-background px-2 font-mono text-[11px] text-foreground outline-none"
          >
            {BOT_AGENTS.map((agent) => (
              <option key={agent} value={agent}>
                {botAgentLabel(agent)}
              </option>
            ))}
          </select>
        </label>

        <div className="flex min-w-[9rem] flex-1 flex-col gap-0.5">
          <span className="text-[10px] text-muted-foreground">复用 / 新建</span>
          <select
            aria-label="成员复用或新建"
            disabled={disabled}
            value={reuseValue}
            aria-invalid={reuseInvalid}
            onChange={(event) => {
              const value = event.target.value
              if (value === 'new') {
                onPatch({ staffing: { mode: 'new' } })
                return
              }
              if (value.startsWith('reuse:')) {
                onPatch({ staffing: { mode: 'reuse', botId: value.slice('reuse:'.length) } })
              }
            }}
            className="h-8 min-w-0 rounded-lg border border-border bg-background px-2 text-[11px] text-foreground outline-none"
          >
            <option value="new">新建 Bot</option>
            {reusableBots.length > 0 ? (
              <optgroup label="复用已有 Bot（模板/名称匹配）">
                {reusableBots.map((bot) => (
                  <option key={bot.id} value={`reuse:${bot.id}`}>
                    复用 @{bot.name} · {botAgentLabel(bot.agent)}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {reuseInvalid && member.staffing.mode === 'reuse' ? (
              <option value={`reuse:${member.staffing.botId}`}>
                复用 @{member.staffing.botId || '未知 Bot'}（不匹配或不存在，请重选）
              </option>
            ) : null}
          </select>
        </div>

        <div className="flex items-center gap-1 pt-4">
          <Button
            type="button"
            variant="ghost-destructive"
            size="icon-xs"
            disabled={disabled}
            onClick={onRemove}
            aria-label={`删除成员 ${member.name || member.handle || member.key}`}
            title="删除成员"
          >
            <Trash2 />
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pl-0.5">
        <span
          className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
            isBuiltinRole ? 'bg-secondary text-muted-foreground' : 'bg-primary/15 text-primary'
          }`}
        >
          {roleBadge}
        </span>
        <span className="text-[11px] text-muted-foreground">{reuseStatusText}</span>
        {canSaveAsTemplate ? (
          <>
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={disabled || savingTemplate || templateSaved}
              onClick={onSaveTemplate}
            >
              {savingTemplate ? <Loader2 className="animate-spin" /> : <BookmarkPlus />}
              {templateSaved
                ? '已保存为模板'
                : templateConflict
                  ? '另存为角色模板'
                  : '保存为角色模板'}
            </Button>
            {templateConflict ? (
              <span className="text-[11px] text-status-warning-foreground">
                角色库已有同 id 角色，将另存为新模板，不覆盖原角色
              </span>
            ) : null}
          </>
        ) : null}
      </div>

      <label className="block space-y-0.5 pl-0.5">
        <span className="text-[10px] text-muted-foreground">角色定位 purpose</span>
        <Input
          density="compact"
          aria-label="角色定位 purpose"
          value={member.purpose}
          maxLength={SQUAD_PURPOSE_MAX_LENGTH}
          disabled={disabled}
          aria-invalid={Boolean(memberError?.purpose)}
          onChange={(event) => onPatch({ purpose: event.target.value })}
          placeholder="一句话说明这个成员负责什么"
        />
      </label>

      <details className="rounded-lg border border-border/60 bg-background/40 px-2.5 py-1.5">
        <summary className="cursor-pointer text-[11px] font-medium text-muted-foreground select-none">
          职责与协作（does / watches / reports / skills）
        </summary>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label className="block space-y-0.5">
            <span className="text-[10px] text-muted-foreground">职责 does</span>
            <Input
              density="compact"
              aria-label="职责 does"
              value={member.does ?? ''}
              maxLength={SQUAD_DOES_MAX_LENGTH}
              disabled={disabled}
              onChange={(event) => {
                const value = event.target.value
                onPatch({ does: value || undefined })
              }}
              placeholder="具体职责与协作方式"
            />
          </label>
          <label className="block space-y-0.5">
            <span className="text-[10px] text-muted-foreground">关注 watches</span>
            <Input
              density="compact"
              aria-label="关注 watches"
              value={member.watches ?? ''}
              maxLength={SQUAD_WATCHES_MAX_LENGTH}
              disabled={disabled}
              onChange={(event) => {
                const value = event.target.value
                onPatch({ watches: value || undefined })
              }}
              placeholder="会关注哪些请求或变化"
            />
          </label>
          <label className="block space-y-0.5">
            <span className="text-[10px] text-muted-foreground">汇报 reports</span>
            <Input
              density="compact"
              aria-label="汇报 reports"
              value={member.reports ?? ''}
              maxLength={SQUAD_REPORTS_MAX_LENGTH}
              disabled={disabled}
              onChange={(event) => {
                const value = event.target.value
                onPatch({ reports: value || undefined })
              }}
              placeholder="向谁汇报什么结果"
            />
          </label>
          <label className="block space-y-0.5">
            <span className="text-[10px] text-muted-foreground">技能 skills（逗号分隔）</span>
            <Input
              density="compact"
              aria-label="技能 skills"
              value={skillsText}
              disabled={disabled}
              aria-invalid={Boolean(memberError?.skills)}
              onChange={(event) => {
                const value = event.target.value
                setSkillsText(value)
                onPatch({ skills: parseSquadSkillsText(value) })
              }}
              onBlur={() => setSkillsText(member.skills.join(', '))}
              placeholder="pr-review-checklist, status-brief"
            />
          </label>
        </div>
      </details>

      {errorLines.length > 0 ? (
        <ul className="space-y-0.5 pl-0.5 text-[11px] text-destructive">
          {errorLines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
