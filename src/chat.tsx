import { orderMoney } from './orderFlow'
import type { SheetOrder } from './sheet'
import { useNavigate } from 'react-router'
import { resyncPushSubscription, setAppBadge } from './push'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

export type ChatThread = {
  lineUserId: string
  displayName: string
  pictureUrl: string
  lastMessage: { text: string; type: string; sender: 'admin' | 'customer'; timestamp: number }
  unreadCount: number
}

export type ChatMessage = {
  messageId: string
  lineUserId: string
  sender: 'admin' | 'customer'
  type: string
  text: string
  payload: Record<string, unknown>
  timestamp: number
  unsent?: boolean
  /** Set on messages shown before the server has confirmed them. */
  pending?: boolean
  failed?: string
}

export type ChatContact = { lineUserId: string; displayName: string; pictureUrl: string }

type ChatState = {
  threads: ChatThread[]
  loaded: boolean
  error: string
  /** Customers with unread messages. */
  totalUnread: number
  refreshThreads: () => Promise<void>
  /** Clears the unread count locally once a thread has been read. */
  markThreadRead: (lineUserId: string) => void
}

const ChatContext = createContext<ChatState>({
  threads: [], loaded: false, error: '', totalUnread: 0,
  refreshThreads: async () => {}, markThreadRead: () => {},
})

const INBOX_POLL_MS = 10_000
/** Fired on window when a push says a customer sent a message; detail is { lineUserId }. */
export const CHAT_PUSH_EVENT = 'sweetie-chat-push'

/** Keeps the LINE inbox (and the unread badge) fresh while the app is open. */
export function ChatProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [threads, setThreads] = useState<ChatThread[]>([])
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')

  const refreshThreads = useCallback(async () => {
    try {
      const response = await fetch('/api/line-chat', { credentials: 'include', cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json() as { threads?: ChatThread[] }
      setThreads(data.threads ?? [])
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load chats.')
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    if (!enabled) return
    void refreshThreads()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refreshThreads() }, INBOX_POLL_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshThreads() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [enabled, refreshThreads])

  // A push from the service worker means a new message: refresh at once instead of waiting for the next poll.
  const navigate = useNavigate()
  useEffect(() => {
    if (!enabled || !('serviceWorker' in navigator)) return
    void resyncPushSubscription()
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; lineUserId?: string; url?: string } | null
      if (data?.type === 'chat-push') {
        void refreshThreads()
        window.dispatchEvent(new CustomEvent(CHAT_PUSH_EVENT, { detail: { lineUserId: data.lineUserId ?? '' } }))
      } else if (data?.type === 'open-url' && data.url?.startsWith('/admin')) {
        navigate(data.url)
      }
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [enabled, navigate, refreshThreads])

  const markThreadRead = useCallback((lineUserId: string) => {
    setThreads((current) => current.map((thread) => thread.lineUserId === lineUserId ? { ...thread, unreadCount: 0 } : thread))
  }, [])

  // One customer counts once, however many unread messages they sent.
  const totalUnread = threads.filter((thread) => thread.unreadCount > 0).length
  useEffect(() => { if (enabled && loaded) setAppBadge(totalUnread) }, [enabled, loaded, totalUnread])
  const value = useMemo(() => ({ threads, loaded, error, refreshThreads, markThreadRead, totalUnread }), [threads, loaded, error, refreshThreads, markThreadRead, totalUnread])
  return <ChatContext.Provider value={value}>{children}</ChatContext.Provider>
}

export function useChat() {
  return useContext(ChatContext)
}

const THREAD_POLL_MS = 5_000

/** Messages of one conversation: loads, polls for new ones, pages back, and sends replies. */
export function useChatThread(lineUserId: string) {
  const { markThreadRead, refreshThreads } = useChat()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [contact, setContact] = useState<ChatContact | null>(null)
  const [hasOlder, setHasOlder] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingOlder, setLoadingOlder] = useState(false)
  const [error, setError] = useState('')
  const lastReadAt = useRef(0)

  const markRead = useCallback(async (list: ChatMessage[]) => {
    const newest = list.filter((message) => message.sender === 'customer' && !message.pending).at(-1)?.timestamp ?? 0
    if (newest <= lastReadAt.current) return
    lastReadAt.current = newest
    markThreadRead(lineUserId)
    await fetch('/api/line-chat', {
      method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'read', userId: lineUserId, readAt: newest }),
    }).catch(() => {})
  }, [lineUserId, markThreadRead])

  const loadLatest = useCallback(async () => {
    try {
      const response = await fetch(`/api/line-chat?userId=${encodeURIComponent(lineUserId)}&limit=60`, { credentials: 'include', cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json() as { messages: ChatMessage[]; hasMore: boolean; contact: ChatContact | null }
      if (data.contact) setContact(data.contact)
      setMessages((current) => {
        const fetchedIds = new Set(data.messages.map((message) => message.messageId))
        const oldestFetched = data.messages[0]?.timestamp ?? Infinity
        // Keep older pages already loaded and replies still waiting for the server.
        const older = current.filter((message) => !message.pending && !message.failed && !fetchedIds.has(message.messageId) && message.timestamp < oldestFetched)
        const waiting = current.filter((message) => (message.pending || message.failed) && !fetchedIds.has(message.messageId.replace(/^pending-/, 'admin-')))
        if (older.length === 0) setHasOlder(data.hasMore)
        return [...older, ...data.messages, ...waiting]
      })
      setError('')
      void markRead(data.messages)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load messages.')
    } finally {
      setLoading(false)
    }
  }, [lineUserId, markRead])

  useEffect(() => {
    setMessages([]); setContact(null); setLoading(true); setHasOlder(false); lastReadAt.current = 0
    void loadLatest()
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void loadLatest() }, THREAD_POLL_MS)
    const onPush = (event: Event) => {
      const pushedUserId = (event as CustomEvent<{ lineUserId: string }>).detail?.lineUserId
      if (!pushedUserId || pushedUserId === lineUserId) void loadLatest()
    }
    const onVisible = () => { if (document.visibilityState === 'visible') void loadLatest() }
    window.addEventListener(CHAT_PUSH_EVENT, onPush)
    document.addEventListener('visibilitychange', onVisible)
    return () => { window.clearInterval(timer); window.removeEventListener(CHAT_PUSH_EVENT, onPush); document.removeEventListener('visibilitychange', onVisible) }
  }, [lineUserId, loadLatest])

  const loadOlder = useCallback(async () => {
    const oldest = messages.find((message) => !message.pending && !message.failed)
    if (!oldest || loadingOlder) return
    setLoadingOlder(true)
    try {
      const response = await fetch(`/api/line-chat?userId=${encodeURIComponent(lineUserId)}&limit=60&before=${Math.floor(oldest.timestamp)}`, { credentials: 'include', cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json() as { messages: ChatMessage[]; hasMore: boolean }
      setMessages((current) => {
        const known = new Set(current.map((message) => message.messageId))
        return [...data.messages.filter((message) => !known.has(message.messageId)), ...current]
      })
      setHasOlder(data.hasMore)
    } catch {
      // The button stays so the admin can try again.
    } finally {
      setLoadingOlder(false)
    }
  }, [lineUserId, loadingOlder, messages])

  /** Shows the reply at once; a failed reply stays with a retry button. Retrying reuses the id so LINE never delivers it twice. */
  const send = useCallback(async (text: string, retryId?: string) => {
    const clientId = retryId?.replace(/^pending-/, '') ?? crypto.randomUUID()
    const localId = `pending-${clientId}`
    setMessages((current) => retryId
      ? current.map((message) => message.messageId === localId ? { ...message, pending: true, failed: undefined } : message)
      : [...current, { messageId: localId, lineUserId, sender: 'admin', type: 'text', text, payload: {}, timestamp: Date.now(), pending: true }])
    try {
      const sent = await sendLineText(lineUserId, text, clientId)
      setMessages((current) => current.map((message) => message.messageId === localId ? sent : message))
      void refreshThreads()
      return true
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : 'Could not send.'
      setMessages((current) => current.map((message) => message.messageId === localId ? { ...message, pending: false, failed: reason } : message))
      return false
    }
  }, [lineUserId, refreshThreads])

  const discard = useCallback((messageId: string) => {
    setMessages((current) => current.filter((message) => message.messageId !== messageId))
  }, [])

  return { messages, contact, hasOlder, loading, loadingOlder, error, loadOlder, send, discard, reload: loadLatest }
}

export function chatContentUrl(messageId: string) {
  return `/api/line-chat?content=${encodeURIComponent(messageId)}`
}


export function formatBaht(value: number) {
  return new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 }).format(value)
}

/** Sends one LINE message to a customer. Reuse clientId when retrying the same text so it is never delivered twice. */
export async function sendLineText(lineUserId: string, text: string, clientId: string = crypto.randomUUID()) {
  const response = await fetch('/api/line-chat', {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'send', userId: lineUserId, text, clientId }),
  })
  const data = await response.json().catch(() => ({})) as { message?: ChatMessage; error?: string }
  if (!response.ok || !data.message) throw new Error(data.error || `HTTP ${response.status}`)
  return data.message
}

/** Thai order summary sent to the customer over LINE. */
export function buildOrderSummaryMessage(order: SheetOrder) {
  const lines = order.lines.map((line) => `• ${line.itemName || 'สินค้า'} × ${line.quantity} — ${formatBaht(line.salePrice)} บาท`)
  const { discount, shipFee, due, paid, outstanding } = orderMoney(order)
  return [
    'สรุปออเดอร์ค่ะ 🧾',
    ...lines,
    ...(discount > 0 ? [`ส่วนลด −${formatBaht(discount)} บาท`] : []),
    ...(shipFee > 0 ? [`ค่าส่ง ${formatBaht(shipFee)} บาท`] : []),
    `ยอดรวม ${formatBaht(due)} บาท`,
    `ชำระแล้ว ${formatBaht(paid)} บาท`,
    `ยอดคงเหลือ ${formatBaht(outstanding)} บาท`,
    'ขอบคุณที่สั่งซื้อนะคะ 💕',
  ].join('\n')
}
