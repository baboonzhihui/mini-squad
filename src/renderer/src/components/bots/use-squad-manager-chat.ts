import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { Bot, BotAgent } from '../../../../shared/bot-types'
import type { SquadManagerStatus, SquadProposal } from './squad-manager-contract'
import { squadManagerErrorMessage } from './squad-manager-errors'
import { buildFallbackSquadProposal } from './squad-manager-model'
import { streamSquadManagerSend } from './squad-manager-send-stream'
import {
  appendFallbackTurn,
  buildFallbackTurn,
  fetchSquadManagerBootstrap,
  nextUiMessageId,
  requestNewSquadManagerSession,
  resolveSendFailure,
  restoreFallbackMessages,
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
  const [engine, setEngine] = useState<BotAgent | null>(null)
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
  const engineRef = useRef<BotAgent | null>(engine)
  const defaultProjectIdRef = useRef(defaultProjectId)
  const existingBotsRef = useRef(existingBots)
  const incomingRef = useRef(onIncomingProposal)
  const resetProposalRef = useRef(onResetProposal)

  useEffect(() => {
    engineRef.current = engine
    defaultProjectIdRef.current = defaultProjectId
    existingBotsRef.current = existingBots
    incomingRef.current = onIncomingProposal
    resetProposalRef.current = onResetProposal
  }, [defaultProjectId, engine, existingBots, onIncomingProposal, onResetProposal])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      streamTokenRef.current += 1
      activeStreamRef.current?.unsubscribe()
      activeStreamRef.current = null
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
      setEngine(boot.engine)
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

  const sendFallbackPrompt = (text: string, appendUser = true): void => {
    const fallbackProposal = buildFallbackSquadProposal({
      prompt: text,
      defaultProjectId: defaultProjectIdRef.current,
      existingBots: existingBotsRef.current
    })
    const turn = buildFallbackTurn({ text, proposal: fallbackProposal })
    setMessages((prev) => appendFallbackTurn(prev, turn, appendUser))
    incomingRef.current(turn.proposal)
    setSendError(null)
  }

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
    const token = ++streamTokenRef.current
    let closed = false
    const finishStream = (): void => {
      closed = true
      activeStreamRef.current = null
      if (token === streamTokenRef.current) {
        sendingRef.current = false
        setSending(false)
        setStreamingText(null)
      }
    }
    const subscription = await streamSquadManagerSend({
      text,
      agent: engineRef.current,
      isCurrent: () => mountedRef.current && token === streamTokenRef.current,
      onAgent: setEngine,
      onProgress: setStreamingText,
      onDone: (finalMessage) => {
        finishStream()
        const message = uiMessageFromHistory(finalMessage)
        setMessages((prev) => [...prev.filter((entry) => entry.id !== message.id), message])
        const incoming = message.proposal ?? finalMessage.proposal
        if (incoming) {
          incomingRef.current(incoming)
        }
      },
      onError: (code, message) => {
        finishStream()
        handleSendFailure(code, message, text)
      },
      onClose: () => {
        finishStream()
        setSendError({ prompt: text, message: 'AI 连接已断开，请重试' })
      }
    })
    if (!subscription) {
      return
    }
    if (closed || !mountedRef.current || token !== streamTokenRef.current) {
      subscription.unsubscribe()
      return
    }
    activeStreamRef.current = subscription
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
    const userMessage: SquadUiMessage = {
      id: nextUiMessageId('u'),
      role: 'user',
      text,
      displayText: text,
      createdAt: Date.now()
    }
    setMessages((prev) => [...prev, userMessage])
    void runManagerSend(text)
    return true
  }

  const retryLastSend = (): void => {
    if (!sendError || sendingRef.current) {
      return
    }
    const prompt = sendError.prompt
    if (!prompt) {
      return
    }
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
    streamTokenRef.current += 1
    activeStreamRef.current?.unsubscribe()
    activeStreamRef.current = null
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
    const next = await requestNewSquadManagerSession({
      engine,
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
      setEngine(next.agent)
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
    engine,
    setEngine,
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
