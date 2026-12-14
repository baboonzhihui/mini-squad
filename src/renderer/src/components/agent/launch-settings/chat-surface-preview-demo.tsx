import type { JSX } from 'react'
import { getIntlLocale, translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export const CHAT_DEMO_FILE = 'auth.ts'
export const CHAT_DEMO_MODEL = 'Opus'
const FILE_SLOT = '\u0001'

export type ChatDemoToken = { text: string; link?: true }

export type ChatDemoCopy = {
  tabTitle: string
  prompt: string
  reply: ChatDemoToken[]
  flow: { name: string; arrow: string | null }[]
}

function chatDemoRevealTokens(text: string, intlLocale: string = getIntlLocale()): ChatDemoToken[] {
  const tokens: ChatDemoToken[] = []
  for (const { segment } of new Intl.Segmenter(intlLocale, { granularity: 'word' }).segment(text)) {
    const last = tokens.at(-1)
    if (last && !last.link && segment.trim() === '') {
      last.text += segment
    } else {
      tokens.push({ text: segment })
    }
  }
  return tokens
}

export function getChatDemoCopy(t: Translate = translate, intlLocale?: string): ChatDemoCopy {
  const [before, ...after] = t(
    'featureTips.chatUiHere.demoReply',
    'Login starts in {{file}}: the browser posts to /login, the server checks the password and creates a session, then redirects you to the app. Here’s the flow:',
    { file: FILE_SLOT }
  ).split(FILE_SLOT)
  return {
    tabTitle: t('featureTips.chatUiHere.demoTabTitle', 'Explain login'),
    prompt: t('featureTips.chatUiHere.demoPrompt', 'Map out how login works'),
    reply: [
      ...chatDemoRevealTokens(before, intlLocale),
      ...(after.length > 0
        ? [
            { text: CHAT_DEMO_FILE, link: true as const },
            ...chatDemoRevealTokens(after.join(''), intlLocale)
          ]
        : [])
    ],
    flow: [
      {
        name: t('featureTips.chatUiHere.demoBrowser', 'Browser'),
        arrow: t('featureTips.chatUiHere.demoPassword', 'password')
      },
      { name: '/login', arrow: '' },
      {
        name: t('featureTips.chatUiHere.demoSession', 'Session'),
        arrow: t('featureTips.chatUiHere.demoCookie', 'cookie')
      },
      { name: t('featureTips.chatUiHere.demoApp', 'App'), arrow: null }
    ]
  }
}

export function FlowDiagram({
  flow,
  frame
}: {
  flow: ChatDemoCopy['flow']
  frame: { nodes: number; arrows: number }
}): JSX.Element {
  return (
    <div className="flex items-end pt-[5px] pb-[10px]">
      {flow.map((node, index) => (
        <div key={node.name} className="contents">
          <span
            data-on={index < frame.nodes}
            className="flex h-[30px] shrink-0 scale-[0.94] items-center rounded-[7px] border border-[color:color-mix(in_srgb,var(--chart-3)_55%,transparent)] bg-[color-mix(in_srgb,var(--chart-1)_16%,var(--chat-canvas))] px-[9px] text-[10.5px] font-medium whitespace-nowrap text-chat-foreground-strong opacity-0 transition-[opacity,scale] duration-300 ease-out data-[on=true]:scale-100 data-[on=true]:opacity-100"
          >
            {node.name}
          </span>
          {node.arrow !== null ? (
            <span
              data-on={index < frame.arrows}
              className="group/arrow flex min-w-[20px] flex-1 flex-col items-center gap-[4px] px-[4px]"
            >
              <span className="relative h-[12px] w-full">
                <span className="absolute left-1/2 -translate-x-1/2 text-[9px] leading-[12px] whitespace-nowrap text-chat-foreground-faint opacity-0 transition-opacity delay-100 duration-300 group-data-[on=true]/arrow:opacity-100">
                  {node.arrow}
                </span>
              </span>
              <span className="flex h-[30px] w-full items-center">
                <span className="h-[1.25px] flex-1 origin-left scale-x-0 bg-chart-3 transition-[scale] duration-300 ease-in-out group-data-[on=true]/arrow:scale-x-100" />
                <svg
                  viewBox="0 0 4 6"
                  fill="none"
                  className="-ml-px h-1.5 w-1 stroke-chart-3 opacity-0 transition-opacity delay-250 duration-100 [stroke-width:1.25] group-data-[on=true]/arrow:opacity-100"
                >
                  <path d="M0 0 L4 3 L0 6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </span>
            </span>
          ) : null}
        </div>
      ))}
    </div>
  )
}
