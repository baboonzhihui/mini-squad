import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import type { UsagePercentageDisplay } from '../../../../../shared/agent-usage/display/usage-percentage-display'
import type { ProviderRateLimits } from '../../../../../shared/agent-usage/rate-limits/rate-limit-types'
import { ProviderSegment } from './StatusBarProviderSegment'
import { getUsageRowProviderName } from './usage-chip-title'
import { UsageUnitLabel } from './usage-unit-label'

export function UsageTriggerPreview({
  providers,
  display,
  hostLabel,
  children
}: {
  providers?: readonly ProviderRateLimits[]
  display: UsagePercentageDisplay
  hostLabel?: string
  children: React.ReactElement
}): React.JSX.Element {
  if (!providers) {
    return children
  }
  return (
    <HoverCard openDelay={180} closeDelay={100}>
      <HoverCardTrigger asChild>
        <span className="inline-flex">{children}</span>
      </HoverCardTrigger>
      <HoverCardContent side="top" align="start" sideOffset={8} variant="row-details">
        <div className="mb-1 flex items-center justify-between gap-2 text-muted-foreground">
          <UsageUnitLabel display={display} />
          <span className="truncate">{hostLabel}</span>
        </div>
        {providers.map((provider) => (
          <div key={provider.provider} className="flex items-center justify-between gap-3 py-1">
            <span>{getUsageRowProviderName(provider)}</span>
            <ProviderSegment p={provider} compact mode="compact" display={display} />
          </div>
        ))}
      </HoverCardContent>
    </HoverCard>
  )
}
