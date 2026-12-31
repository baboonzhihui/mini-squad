import { GitBranch } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { getWorktreeGitIdentityDisplay } from '../../../../shared/worktree/row-display/git-identity-display'
import { BotGroupSourceLink } from './BotGroupSourceLink'
import { useBotGroupCode } from './code/use-bot-group-code'

/** The group's name, and the branch it really works on. */
export function BotGroupHeaderBar({
  roomName,
  group
}: {
  roomName: string
  group: BotGroup
}): React.JSX.Element {
  const t = useTranslate()
  const code = useBotGroupCode(group)
  const identity =
    code?.isGit && !code.reading ? getWorktreeGitIdentityDisplay(code.owner.worktree) : null
  const branch = identity?.kind === 'branch' ? identity.branchName : code?.copy?.branch
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-4 py-2">
      <span className="shrink-0 truncate text-sm font-semibold text-foreground"># {roomName}</span>
      {branch ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-2xs text-muted-foreground">
              <GitBranch className="size-3 shrink-0" />
              <span className="max-w-44 truncate">{branch}</span>
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="start">
            {code?.copy
              ? t('bots.groups.code.mergesInto', '{{branch}} → merges into {{target}}', {
                  branch,
                  target: code.copy.target
                })
              : t('bots.groups.code.shared', 'Project folder · shared with other groups')}
          </TooltipContent>
        </Tooltip>
      ) : null}
      <BotGroupSourceLink url={group.sourceUrl} />
    </div>
  )
}
