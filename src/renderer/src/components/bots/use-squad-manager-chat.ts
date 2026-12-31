import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { BotAgent } from '../../../../shared/bot-types'
import type { BotLaunch } from '../../../../shared/bots/bot-launch'
import type { SquadManagerImage, SquadManagerStatus } from '../../../../shared/bots/squad-manager'
import { stopSquadManagerTurn } from './squad-manager-contract'
import { sanitizeSquadMessage, squadManagerErrorMessage } from './squad-manager-errors'
import { connectSquadManagerStream } from './squad-manager-send-stream'
import {
  createUserUiMessage,
  fetchSquadManagerBootstrap,
  pickInitialManagerSetup,
  resolveManagerLaunchParam,
  type SendErrorState,
  type SquadManagerPrompt,
  writeManagerAgentSetupDraft
} from './squad-manager-chat-session'
import {
  createWelcomeMessage,
  settleCard,
  uiMessageFromHistory,
  type SettleSquadCard,
  type SquadCards,
  type SquadUiMessage
} from './squad-manager-messages'

export type { SendErrorState } from './squad-manager-chat-session'

export function useSquadManagerChat(args: {
  /** The cards the newest reply asks for; none clears what was showing. */
  onCards: (cards: SquadCards) => void
}) {
  const [booting, setBooting] = useState(true)
  const [initError, setInitError] = useState<string | null>(null)
  const [status, setStatus] = useState<SquadManagerStatus | null>(null)
  const [setup, setSetup] = useState<{ engine: BotAgent | null; launch?: BotLaunch }>({
    engine: null
  })
  /** Why no engine can answer; null while one can. */
  const [unavailable, setUnavailable] = useState<string | null>(null)
  const [messages, setMessages] = useState<SquadUiMessage[]>(() => [createWelcomeMessage()])
  const [sending, setSending] = useState(false)
  const [streamingText, setStreamingText] = useState<string | null>(null)
  const [sendError, setSendError] = useState<SendErrorState | null>(null)
  /** Written before the first read came back, which looks for engines for seconds; sent once it does. */
  const [early, setEarly] = useState<SquadUiMessage | null>(null)

  const mountedRef = useRef(true)
  const sendingRef = useRef(false)
  const earlyRef = useRef<SquadManagerPrompt | null>(null)
  const activeStreamRef = useRef<{ unsubscribe: () => void } | null>(null)
  const streamTokenRef = useRef(0)
  const loadTokenRef = useRef(0)
  const activePromptRef = useRef<SquadManagerPrompt>({ text: '' })
  const setupRef = useRef(setup)
  const serverSetupRef = useRef<{ agent: BotAgent | null; launch?: BotLaunch }>({ agent: null })
  const depsRef = useRef(args)
  useEffect(() => {
    setupRef.current = setup
    depsRef.current = args
  })

  const applySetup = (agent: BotAgent | null, nextLaunch?: BotLaunch, fromServer = false): void => {
    const next = { engine: agent, launch: nextLaunch }
    setupRef.current = next
    setSetup(next)
    if (fromServer) {
      serverSetupRef.current = { agent, launch: nextLaunch }
    }
    if (agent) {
      writeManagerAgentSetupDraft({ agent, launch: nextLaunch })
    }
  }

  const stopStream = (): void => {
    streamTokenRef.current += 1
    activeStreamRef.current?.unsubscribe()
    activeStreamRef.current = null
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      stopStream()
    }
  }, [])

  const launchParam = () =>
    resolveManagerLaunchParam(
      serverSetupRef.current,
      setupRef.current.engine,
      setupRef.current.launch
    )

  /** Sends `prompt`, or picks up its answer already under way when the page comes back to it. */
  const watchManagerTurn = async (prompt: SquadManagerPrompt, underWay = false): Promise<void> => {
    if (sendingRef.current) {
      return
    }
    sendingRef.current = true
    activePromptRef.current = prompt
    setSending(true)
    setStreamingText('')
    setSendError(null)
    const requested = setupRef.current
    let resolvedAgent = requested.engine
    await connectSquadManagerStream({
      prompt: underWay ? null : prompt,
      agent: requested.engine,
      launch: launchParam(),
      token: ++streamTokenRef.current,
      streamTokenRef,
      activeStreamRef,
      sendingRef,
      mountedRef,
      onAgent: (nextAgent) => {
        resolvedAgent = nextAgent
        applySetup(nextAgent, nextAgent === requested.engine ? requested.launch : undefined)
      },
      onSession: (sessionId) => setStatus((prev) => prev && { ...prev, sessionId }),
      onProgress: setStreamingText,
      onFinish: () => {
        setSending(false)
        setStreamingText(null)
      },
      onDone: (finalMessage) => {
        applySetup(
          resolvedAgent,
          resolvedAgent === requested.engine ? requested.launch : undefined,
          true
        )
        const message = uiMessageFromHistory(finalMessage)
        setMessages((prev) => [...prev.filter((entry) => entry.id !== message.id), message])
        if (message.cards) {
          depsRef.current.onCards(message.cards)
        }
      },
      onError: (code, rawMessage) => {
        const message = sanitizeSquadMessage(rawMessage)
        if (code === 'no_engine' || code === 'bots_disabled') {
          setUnavailable(message)
        }
        setSendError({
          ...(code ? { code } : {}),
          message: message || '发送失败，请重试',
          prompt
        })
      },
      onClose: () => setSendError({ prompt, message: 'AI 连接已断开，请重试' })
    })
  }

  const loadSession = async (): Promise<void> => {
    const token = ++loadTokenRef.current
    setBooting(true)
    setInitError(null)
    try {
      const boot = await fetchSquadManagerBootstrap()
      if (!mountedRef.current || token !== loadTokenRef.current) {
        return
      }
      setStatus(boot.status)
      setUnavailable(boot.status.available ? null : (boot.status.message ?? ''))
      serverSetupRef.current = { agent: boot.engine, launch: boot.launch }
      const initial = pickInitialManagerSetup(boot.status.agents, boot.engine, boot.launch)
      setupRef.current = initial
      setSetup(initial)
      setMessages(boot.messages)
      // One stopped before this read came back keeps its Retry.
      setSendError((error) => (error?.code === 'cancelled' ? error : null))
      setStreamingText(null)
      depsRef.current.onCards(boot.cards)
      if (boot.answering !== null) {
        void watchManagerTurn(boot.answering, true)
      } else if (boot.unanswered !== null) {
        setSendError({ prompt: boot.unanswered, message: '这条消息没有收到回复，可点击重试' })
      }
    } catch (err) {
      if (mountedRef.current && token === loadTokenRef.current) {
        setInitError(squadManagerErrorMessage(err))
      }
    }
    if (mountedRef.current && token === loadTokenRef.current) {
      setBooting(false)
      sendEarly()
    }
  }

  const sendEarly = (): void => {
    const prompt = earlyRef.current
    earlyRef.current = null
    setEarly(null)
    if (!prompt) {
      return
    }
    setMessages((prev) => [...prev, createUserUiMessage(prompt)])
    if (sendingRef.current) {
      setSendError({ prompt, message: '上一条还在回答，等它答完再点重试' })
    } else {
      void watchManagerTurn(prompt)
    }
  }

  const loadSessionOnMount = useEffectEvent(() => void loadSession())
  useEffect(() => void loadSessionOnMount(), [])

  const sendText = (rawText: string, images: readonly SquadManagerImage[] = []): boolean => {
    const text = rawText.trim()
    if (
      (!text && images.length === 0) ||
      sendingRef.current ||
      earlyRef.current ||
      initError ||
      unavailable !== null
    ) {
      return false
    }
    if (text.length > 8000) {
      toast.error('消息过长，请控制在 8000 字以内')
      return false
    }
    setSendError(null)
    const prompt = { text, ...(images.length > 0 ? { images } : {}) }
    if (booting) {
      earlyRef.current = prompt
      setEarly(createUserUiMessage(prompt))
      return true
    }
    setMessages((prev) => [...prev, createUserUiMessage(prompt)])
    void watchManagerTurn(prompt)
    return true
  }

  const retryLastSend = (): void => {
    if (!sendError || sendingRef.current) {
      return
    }
    setSendError(null)
    void watchManagerTurn(sendError.prompt)
  }

  const cancelSending = (): void => {
    const unsent = earlyRef.current
    if (!sendingRef.current && !unsent) {
      return
    }
    earlyRef.current = null
    setEarly(null)
    if (!unsent) {
      stopStream()
      void stopSquadManagerTurn().catch((err: unknown) =>
        toast.error(squadManagerErrorMessage(err))
      )
    }
    sendingRef.current = false
    setSending(false)
    setStreamingText(null)
    setSendError({
      code: 'cancelled',
      message: '已取消本次生成，可点击重试',
      prompt: unsent ?? activePromptRef.current
    })
  }

  const settle: SettleSquadCard = (id, state) => setMessages((prev) => settleCard(prev, id, state))

  return {
    booting,
    initError,
    status,
    engine: setup.engine,
    launch: setup.launch,
    setAgentSetup: (next: { agent: BotAgent; launch?: BotLaunch }) =>
      applySetup(next.agent, next.launch),
    unavailable,
    messages,
    early,
    sending,
    streamingText,
    sendError,
    loadSession,
    sendText,
    retryLastSend,
    cancelSending,
    settleCard: settle
  }
}
