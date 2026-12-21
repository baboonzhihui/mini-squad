// Full rich-text Markdown renderer for Squad manager messages, reusing native chat's safe pipeline.
import { memo } from 'react'
import { cn } from '@/lib/class-names'
import { NativeChatMarkdown } from '../native-chat/markdown/NativeChatMarkdown'
import { NativeChatDeferredCodeBlock } from '../native-chat/markdown/code/NativeChatCodeBlock'

const MANAGER_RICH_TEXT_DENSITY =
  'text-[13.5px] leading-relaxed text-foreground [&>:first-child]:mt-0 [&>:last-child]:mb-0 [&_[data-native-chat-code-block]]:my-2.5 [&_:is(h1,h2,h3,h4,h5,h6)]:mt-3.5 [&_:is(h1,h2,h3,h4,h5,h6)]:mb-1.5'

export const SquadManagerMessageText = memo(function SquadManagerMessageText({
  text,
  streaming = false,
  className
}: {
  text: string
  streaming?: boolean
  className?: string
}): React.JSX.Element {
  return (
    <NativeChatMarkdown
      content={text}
      variant="document"
      renderCodeBlock={NativeChatDeferredCodeBlock}
      streaming={streaming}
      renderImages={false}
      className={cn(MANAGER_RICH_TEXT_DENSITY, className)}
    />
  )
})
