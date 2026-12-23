import { Terminal, Users } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { useTranslate } from '@/i18n/use-translate'

export function ProjectItemBadge({ kind }: { kind: 'group' | 'workspace' }): React.JSX.Element {
  const t = useTranslate()
  const group = kind === 'group'
  const Icon = group ? Users : Terminal
  const label = group
    ? t('bots.groups.groupBadge', 'Group')
    : t('bots.groups.workspaceBadge', 'Workspace')
  return (
    <Badge variant={group ? 'projectGroupChat' : 'projectWorkspace'} title={label}>
      <Icon aria-hidden="true" />
      <span className="@max-[15rem]:sr-only">{label}</span>
    </Badge>
  )
}
