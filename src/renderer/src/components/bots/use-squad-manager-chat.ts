import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { Bot, BotAgent } from '../../../../shared/bot-types'
import type { BotLaunch, SquadManagerStatus, SquadProposal } from './squad-manager-contract'
import { squadManagerErrorMessage } from './squad-manager-errors'
import { connectSquadManagerStream } from './squad-manager-send-stream'
import {
  applyFallbackPrompt,
  createUserUiMessage,
  fetchSquadManagerBootstrap,
  pickInitialManagerSetup,
  requestNewSquadManagerSession,
  resolveManagerLaunchParam,
  resolveSendFailure,
  restoreFallbackMessages,
  writeManagerAgentSetupDraft,
  type SendErrorState
} from './squad-manager-chat-helpers'
import {
  createWelcomeMessage,
  uiMessageFromHistory,
  type SquadUiMessage
} from './squad-manager-messages'

export type { SendErrorState } from './squad-manager-chat-helpers'

export function useSquadManagerChat({
  defaultProjectId,
  existingBots,
  onIncomingProposal,
  onResetProposal
}: {
  defaultProjectId: string
  existingBots: readonly Bot[]
  onIncomingProposal: (proposal: SquadProposal) => void
  onResetProposal: () => void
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
  const [sendError, setSendError] = useState<SendErrorState | null>(null)

  const mountedRef = useRef(true)
  const sendingRef = useRef(false)
  const activeStreamRef = useRef<{ unsubscribe: () => void } | null>(null)
  const streamTokenRef = useRef(0)
  const loadTokenRef = useRef(0)
  const activePromptRef = useRef('')
  const setupRef = useRef(setup)
  const serverSetupRef = useRef<{ agent: BotAgent | null; launch?: BotLaunch }>({ agent: null })
  const defaultProjectIdRef = useRef(defaultProjectId)
  const existingBotsRef = useRef(existingBots)
  const incomingRef = useRef(onIncomingProposal)
  const resetProposalRef = useRef(onResetProposal)

  useEffect(() => {
    setupRef.current = setup
    defaultProjectIdRef.current = defaultProjectId
    existingBotsRef.current = existingBots
    incomingRef.current = onIncomingProposal
    resetProposalRef.current = onResetProposal
  }, [defaultProjectId, existingBots, onIncomingProposal, onResetProposal, setup])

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

  const setAgentSetup = (next: { agent: BotAgent; launch?: BotLaunch }): void =>
    applySetup(next.agent, next.launch)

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

  const activateFallback = (reason: string): void => {
    setFallbackReason(reason)
    sendingRef.current = false
    setSending(false)
    setStreamingText(null)
    setSendError(null)
    resetProposalRef.current()
    const restored = restoreFallbackMessages()
    setMessages(restored.messages)
    if (restored.lastProposal) {
      incomingRef.current(restored.lastProposal)
    }
  }

  const loadSession = async (): Promise<void> => {
    const token = ++loadTokenRef.current
    setBooting(true)
    setInitError(null)
    try {
      const { status: nextStatus, boot } = await fetchSquadManagerBootstrap()
      if (!mountedRef.current || token !== loadTokenRef.current) {
        return
      }
      setStatus(nextStatus)
      serverSetupRef.current = { agent: boot.engine, launch: boot.launch }
      const initial = pickInitialManagerSetup(nextStatus.agents, boot.engine, boot.launch)
      setupRef.current = initial
      setSetup(initial)
      if (!boot.available) {
        activateFallback(boot.fallbackReason ?? '')
        return
      }
      setFallbackReason(null)
      setMessages(boot.messages)
      setSendError(null)
      setStreamingText(null)
      resetProposalRef.current()
      if (boot.lastProposal) {
        incomingRef.current(boot.lastProposal)
      }
    } catch (err) {
      if (!mountedRef.current || token !== loadTokenRef.current) {
        return
      }
      setInitError(squadManagerErrorMessage(err))
    } finally {
      if (mountedRef.current && token === loadTokenRef.current) {
        setBooting(false)
      }
    }
  }

  const loadSessionOnMount = useEffectEvent(() => {
    void loadSession()
  })
  useEffect(() => {
    void loadSessionOnMount()
  }, [])

  const sendFallbackPrompt = (prompt: string, appendUser = true): void =>
    applyFallbackPrompt({
      prompt,
      defaultProjectId: defaultProjectIdRef.current,
      existingBots: existingBotsRef.current,
      appendUser,
      setMessages,
      onProposal: (proposal) => incomingRef.current(proposal),
      clearError: () => setSendError(null)
    })

  const handleSendFailure = (code: string | null, rawMessage: string, prompt: string): void => {
    const failure = resolveSendFailure(code, rawMessage, prompt)
    if (failure.kind === 'fallback') {
      setFallbackReason(failure.fallbackReason)
      sendFallbackPrompt(prompt, false)
      return
    }
    setSendError(failure.error)
  }

  const runManagerSend = async (text: string): Promise<void> => {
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
      text,
      agent: requested.engine,
      launch: resolveManagerLaunchParam(serverSetupRef.current, requested.engine, requested.launch),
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
        const effectiveLaunch = resolvedAgent === requested.engine ? requested.launch : undefined
        applySetup(resolvedAgent, effectiveLaunch, true)
        const message = uiMessageFromHistory(finalMessage)
        setMessages((prev) => [...prev.filter((entry) => entry.id !== message.id), message])
        const incoming = message.proposal ?? finalMessage.proposal
        if (incoming) {
          incomingRef.current(incoming)
        }
      },
      onError: (code, message) => handleSendFailure(code, message, text),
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
      return true
    }
    setMessages((prev) => [...prev, createUserUiMessage(text)])
    void runManagerSend(text)
    return true
  }

  const retryLastSend = (): void => {
    if (!sendError || sendingRef.current || !sendError.prompt) {
      return
    }
    const prompt = sendError.prompt
    setSendError(null)
    if (fallbackReason) {
      sendFallbackPrompt(prompt, false)
      return
    }
    void runManagerSend(prompt)
  }

  const cancelSending = (): void => {
    if (!sendingRef.current) {
      return
    }
    stopStream()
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
    const current = setupRef.current
    const next = await requestNewSquadManagerSession({
      engine: current.engine,
      launch: resolveManagerLaunchParam(serverSetupRef.current, current.engine, current.launch),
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
    resetProposalRef.current()
    setSendError(null)
    setStreamingText(null)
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
    setAgentSetup,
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
