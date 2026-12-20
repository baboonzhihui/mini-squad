import { createElement } from 'react'
import type { LucideProps } from 'lucide-react'
import squadIconUrl from '../../../../../../resources/icon.png?url'
import { cn } from '@/lib/class-names'

export function OrcaLogoSettingsIcon({ className }: LucideProps): React.JSX.Element {
  return createElement('img', {
    src: squadIconUrl,
    alt: '',
    'aria-hidden': true,
    className: cn('object-contain', className)
  })
}
