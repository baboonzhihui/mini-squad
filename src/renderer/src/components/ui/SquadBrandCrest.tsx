import { cn } from '@/lib/class-names'

/** Minimalist geometric crest matching the mini-squad Obsidian/Porcelain prototype. */
export function SquadBrandCrest({
  size = 'sm',
  className
}: {
  size?: 'sm' | 'lg'
  className?: string
}): React.JSX.Element {
  const isLg = size === 'lg'
  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden',
        isLg ? 'size-16 rounded-2xl' : 'size-6 rounded-lg',
        className
      )}
      style={{
        background: 'linear-gradient(135deg, var(--primary) 0%, #D97706 100%)',
        boxShadow: isLg
          ? '0 8px 26px rgba(229, 169, 60, 0.30)'
          : '0 2px 10px rgba(229, 169, 60, 0.25)'
      }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        className={isLg ? 'size-8 text-[#0B0D12]' : 'size-3.5 text-[#0B0D12]'}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <polygon points="12 2 21 7 21 17 12 22 3 17 3 7 12 2" />
        <circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none" />
      </svg>
    </div>
  )
}
