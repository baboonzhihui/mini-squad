import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { Bot, BotAgent } from '../../../../shared/bot-types'
import type {
  BotLaunch,
  SquadManagerStatus,
  SquadProposal,
  SquadRoleAction
} from './squad-manager-contract'
import { stopSquadManagerTurn } from './squad-manager-contract'
import { squadManagerErrorMessage } from './squad-manager-errors'
import { connectSquadManagerStream } from './squad-manager-send-stream'
import * as h from './squad-manager-chat-session'
import {
  createWelcomeMessage,
  uiMessageFromHistory,
  type SquadUiMessage
} from './squad-manager-messages'

export type { SendErrorState } from './squad-manager-chat-session'

export function useSquadManagerChat(args: {
  defaultProjectId: string
  existingBots: readonly Bot[]
  onIncomingCards: (cards: { proposal?: SquadProposal; roleAction?: SquadRoleAction }) => void
  onResetCards: () => void
}) {
  const [booting, setBooting] = useState(true)
  const [initError, setInitError] = useState<string | null>(null)
  const [status, setStatus] = useState<SquadManagerStatus | null>(null)
  const [setup, setSetup] = useState<{ engine: BotAgent | null; launch?: BotLaunch }>({
    engine: null
  })
  const [fallbackReason, setFallbackReason] = useState<string | null>(null)
  const [messages, setMessages] = useState<SquadUiMessage[]>(() => [createWelcomeMessage(false)])
  const [sending, setSending] = useState(false)
  const [streamingText, setStreamingText] = useState<string | null>(null)
  const [sendError, setSendError] = useState<h.SendErrorState | null>(null)

  const mountedRef = useRef(true)
  const sendingRef = useRef(false)
  const activeStreamRef = useRef<{ unsubscribe: () => void } | null>(null)
  const streamTokenRef = useRef(0)
  const loadTokenRef = useRef(0)
  const activePromptRef = useRef('')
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
      h.writeManagerAgentSetupDraft({ agent, launch: nextLaunch })
    }
  }

  const stopStream = (): void => {
    streamTokenRef.current += 1
    activeStreamRef.current?.unsubscribe()
    activeStreamRef.current = null
  }
  const resetTransient = (): void => {
    depsRef.current.onResetCards()
    setSendError(null)
    setStreamingText(null)
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      stopStream()
    }
  }, [])

  const activateFallback = (reason: string): void => {
    setFallbackReason(reason)
    sendingRef.current = false
    setSending(false)
    resetTransient()
    const restored = h.restoreFallbackMessages()
    setMessages(restored.messages)
    if (restored.lastProposal) {
      depsRef.current.onIncomingCards({ proposal: restored.lastProposal })
    }
  }

  const loadSession = async (): Promise<void> => {
    const token = ++loadTokenRef.current
    setBooting(true)
    setInitError(null)
    try {
      const { status: nextStatus, boot } = await h.fetchSquadManagerBootstrap()
      if (!mountedRef.current || token !== loadTokenRef.current) {
        return
      }
      setStatus(nextStatus)
      serverSetupRef.current = { agent: boot.engine, launch: boot.launch }
      const initial = h.pickInitialManagerSetup(nextStatus.agents, boot.engine, boot.launch)
      setupRef.current = initial
      setSetup(initial)
      if (!boot.available) {
        activateFallback(boot.fallbackReason ?? '')
      } else {
        setFallbackReason(null)
        setMessages(boot.messages)
        resetTransient()
        if (boot.lastProposal || boot.lastRoleAction) {
          depsRef.current.onIncomingCards({
            proposal: boot.lastProposal ?? undefined,
            roleAction: boot.lastRoleAction ?? undefined
          })
        }
        if (boot.answering !== null) {
          void watchManagerTurn(boot.answering, true)
        } else if (boot.unanswered !== null) {
          setSendError({ prompt: boot.unanswered, message: '这条消息没有收到回复，可点击重试' })
        }
      }
    } catch (err) {
      if (mountedRef.current && token === loadTokenRef.current) {
        setInitError(squadManagerErrorMessage(err))
      }
    }
    if (mountedRef.current && token === loadTokenRef.current) {
      setBooting(false)
    }
  }

  const loadSessionOnMount = useEffectEvent(() => void loadSession())
  useEffect(() => void loadSessionOnMount(), [])

  const sendFallbackPrompt = (prompt: string, appendUser = true): void =>
    h.applyFallbackPrompt({
      prompt,
      defaultProjectId: depsRef.current.defaultProjectId,
      existingBots: depsRef.current.existingBots,
      appendUser,
      setMessages,
      onProposal: (proposal) => depsRef.current.onIncomingCards({ proposal }),
      clearError: () => setSendError(null)
    })

  const launchParam = () =>
    h.resolveManagerLaunchParam(
      serverSetupRef.current,
      setupRef.current.engine,
      setupRef.current.launch
    )

  /** Sends `text`, or picks up its answer already under way when the page comes back to it. */
  const watchManagerTurn = async (text: string, underWay = false): Promise<void> => {
    if (sendingRef.current) {
      return
    }
    sendingRef.current = true
    activePromptRef.current = text
    setSending(true)
    setStreamingText('')
    setSendError(null)
    const requested = setupRef.current
    let resolvedAgent = requested.engine
    await connectSquadManagerStream({
      text: underWay ? null : text,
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
        const proposal = !message.proposalApplied
          ? (message.proposal ?? finalMessage.proposal)
          : undefined
        const roleAction = !message.roleActionApplied
          ? (message.roleAction ?? finalMessage.roleAction)
          : undefined
        if (proposal || roleAction) {
          depsRef.current.onIncomingCards({ proposal, roleAction })
        }
      },
      onError: (code, rawMessage) => {
        const failure = h.resolveSendFailure(code, rawMessage, text)
        if (failure.kind === 'fallback') {
          setFallbackReason(failure.fallbackReason)
          sendFallbackPrompt(text, false)
          return
        }
        setSendError(failure.error)
      },
      onClose: () => setSendError({ prompt: text, message: 'AI 连接已断开，请重试' })
    })
  }

  const sendText = (rawText: string): boolean => {
    const text = rawText.trim()
    if (!text || sendingRef.current || booting || initError) {
      return false
    }
    if (text.length > 8000) {
      toast.error('消息过长，请控制在 8000 字以内')
      return false
    }
    setSendError(null)
    if (fallbackReason) {
      sendFallbackPrompt(text)
    } else {
      setMessages((prev) => [...prev, h.createUserUiMessage(text)])
      void watchManagerTurn(text)
    }
    return true
  }

  const retryLastSend = (): void => {
    if (!sendError || sendingRef.current || !sendError.prompt) {
      return
    }
    setSendError(null)
    if (fallbackReason) {
      sendFallbackPrompt(sendError.prompt, false)
      return
    }
    void watchManagerTurn(sendError.prompt)
  }

  const cancelSending = (): void => {
    if (!sendingRef.current) {
      return
    }
    stopStream()
    void stopSquadManagerTurn().catch((err: unknown) => toast.error(squadManagerErrorMessage(err)))
    sendingRef.current = false
    setSending(false)
    setStreamingText(null)
    setSendError({
      code: 'cancelled',
      message: '已取消本次生成，可点击重试',
      prompt: activePromptRef.current
    })
  }

  const startNewSession = async (): Promise<void> => {
    if (booting) {
      return
    }
    const next = await h.requestNewSquadManagerSession({
      engine: setupRef.current.engine,
      launch: launchParam(),
      fallbackReason,
      sending: sendingRef.current,
      cancelSending
    })
    if (next.kind === 'error') {
      return
    }
    const fallbackReset = next.kind === 'fallback'
    if (!fallbackReset) {
      setStatus(next.status)
      applySetup(next.agent, next.launch, true)
    }
    setMessages([createWelcomeMessage(fallbackReset)])
    resetTransient()
    if (!fallbackReset && next.fallbackReason !== null) {
      activateFallback(next.fallbackReason)
    }
  }

  return {
    booting,
    initError,
    status,
    engine: setup.engine,
    launch: setup.launch,
    setAgentSetup: (next: { agent: BotAgent; launch?: BotLaunch }) =>
      applySetup(next.agent, next.launch),
    fallbackReason,
    messages,
    sending,
    streamingText,
    sendError,
    loadSession,
    sendText,
    retryLastSend,
    cancelSending,
    startNewSession
  }
}
