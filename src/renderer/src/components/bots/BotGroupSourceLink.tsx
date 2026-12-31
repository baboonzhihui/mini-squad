import { CircleDot, GitPullRequest } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { parseGitHubIssueOrPRLink } from '../../../../shared/github/repositories/links'

/** The GitHub issue or pull request a group is for; opens it. */
export function BotGroupSourceLink({ url }: { url: string | undefined }): React.JSX.Element | null {
  const t = useTranslate()
  const link = url ? parseGitHubIssueOrPRLink(url) : null
  if (!url || !link) {
    return null
  }
  const Icon = link.type === 'pr' ? GitPullRequest : CircleDot
  const name = `${link.slug.owner}/${link.slug.repo}#${link.number}`
  const label =
    link.type === 'pr'
      ? t('bots.groups.openSourcePr', 'Open pull request {{name}}', { name })
      : t('bots.groups.openSourceIssue', 'Open issue {{name}}', { name })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onClick={() => openAppHttpLink(url)}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-2xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon className="size-3 shrink-0" />#{link.number}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="start">
        {label}
      </TooltipContent>
    </Tooltip>
  )
}
