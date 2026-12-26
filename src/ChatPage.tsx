import { Fragment, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { AlertCircle, AlertTriangle, Check, ChevronLeft, ChevronRight, Clock3, Copy, FileText, LoaderCircle, MapPin, MessageCircle, MessageSquareText, MoreHorizontal, PackagePlus, RefreshCw, RotateCw, Search, SendHorizontal, ShoppingBag, Trash2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import sweetieAvatar from './assets/sweetie-avatar.webp'
import { buildOrderSummaryMessage, chatContentUrl, formatBaht, useChat, useChatThread, type ChatContact, type ChatMessage, type ChatThread } from './chat'
import { normalizeLineName } from './lineContacts'
import { NotificationPrompt } from './PushSettings'
import type { OrderAddress, SheetOrder } from './sheet'
import { AddressFields } from './OrderSteps'
import { imageToDataUrl } from './imageData'
import { ProductDialog } from './ProductsPage'
import { useProducts } from './products'
import { flowOf, latestAddress, looksLikeAddress, orderMoney, parseAddress, stepRank } from './orderFlow'
import { ActionSheet } from './ui/ActionSheet'
import { buildPaymentMessage, buildTrackingMessage } from './customerMessages'
import { owedOn } from './orderTasks'
import { paymentStatusLabel, shippingStatusLabel } from './ui/status'
import { BottomNavigation, ScreenHeader, SkeletonLine } from './ui/components'

/** An order from any sheet, with what the chat screen needs to show and link it. */
export type ChatOrderRef = { sheetId: string; sheetLabel: string; order: SheetOrder; sortTime: number }

const MAX_MESSAGE_LENGTH = 5000
const QUICK_REPLY_KEYS = ['greeting', 'checking', 'paid', 'shipped', 'address', 'thanks'] as const


function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

function formatThreadTime(timestamp: number, language: string) {
  const date = new Date(timestamp)
  const now = new Date()
  if (sameDay(date, now)) return date.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (sameDay(date, yesterday)) return language.startsWith('th') ? 'เมื่อวาน' : 'Yesterday'
  return date.toLocaleDateString(language, date.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: '2-digit' })
}

/** Where a conversation comes from. Only LINE today; Instagram and Facebook can join later. */
export type ChatChannel = 'line'

function ChannelBadge({ channel }: { channel: ChatChannel }) {
  if (channel !== 'line') return null
  return (
    <span className="channel-badge channel-line" title="LINE">
      <svg viewBox="0 0 24 24" width="100%" height="100%" aria-hidden="true" focusable="false">
        <rect width="24" height="24" rx="6" fill="#06C755" />
        <path fill="#fff" d="M12 5.2c-4.3 0-7.8 2.8-7.8 6.3 0 3.1 2.8 5.7 6.5 6.2.3.1.6.2.7.4.1.2.1.5 0 .7l-.1.7c0 .2-.2.8.7.4.9-.4 4.9-2.9 6.7-4.9 1.2-1.4 1.8-2.8 1.8-3.5 0-3.5-3.5-6.3-7.8-6.3Z" />
        <path fill="#06C755" d="M8.6 13.6H7.1a.3.3 0 0 1-.3-.3V10a.3.3 0 0 1 .6 0v3h1.2a.3.3 0 0 1 0 .6Zm1.3-.3a.3.3 0 0 1-.6 0V10a.3.3 0 0 1 .6 0Zm3.6 0a.3.3 0 0 1-.5.2l-1.6-2.2v2a.3.3 0 0 1-.6 0V10a.3.3 0 0 1 .5-.2l1.6 2.2v-2a.3.3 0 0 1 .6 0Zm2.4-2.1a.3.3 0 0 1 0 .6h-.9v.6h.9a.3.3 0 0 1 0 .6h-1.2a.3.3 0 0 1-.3-.3V10c0-.2.1-.3.3-.3h1.2a.3.3 0 0 1 0 .6h-.9v.6Z" />
      </svg>
    </span>
  )
}

function ChatAvatar({ pictureUrl, className = '', channel }: { pictureUrl?: string; className?: string; channel?: ChatChannel }) {
  const [failed, setFailed] = useState('')
  const source = pictureUrl && failed !== pictureUrl ? pictureUrl : sweetieAvatar
  return (
    <span className={`chat-avatar-wrap ${className}`.trim()}>
      <span className="chat-avatar" aria-hidden="true"><img src={source} alt="" referrerPolicy="no-referrer" onError={() => { if (pictureUrl) setFailed(pictureUrl) }} /></span>
      {channel && <ChannelBadge channel={channel} />}
    </span>
  )
}

/** One-line description of a message for the inbox. */
function usePreviewText() {
  const { t } = useTranslation()
  return (message: Pick<ChatMessage, 'type' | 'text' | 'sender'>) => {
    const body = message.type === 'text' ? message.text
      : message.type === 'image' ? t('chat.preview.image')
        : message.type === 'video' ? t('chat.preview.video')
          : message.type === 'audio' ? t('chat.preview.audio')
            : message.type === 'sticker' ? t('chat.preview.sticker')
              : message.type === 'location' ? `${t('chat.preview.location')}${message.text ? ` ${message.text}` : ''}`
                : message.type === 'file' ? `${t('chat.preview.file')}${message.text ? ` ${message.text}` : ''}`
                  : t('chat.preview.unknown')
    return message.sender === 'admin' ? `${t('chat.you')}: ${body}` : body
  }
}

const LONG_PRESS_MS = 450

/** Long press (or right click) on a row opens a preview; the tap that ends a long press does not open the chat. */
function useLongPress(onLongPress: () => void) {
  const timer = useRef(0)
  const start = useRef<{ x: number; y: number } | null>(null)
  const fired = useRef(false)
  const cancel = () => { window.clearTimeout(timer.current); start.current = null }
  return {
    onPointerDown: (event: ReactPointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      fired.current = false
      start.current = { x: event.clientX, y: event.clientY }
      timer.current = window.setTimeout(() => {
        fired.current = true
        start.current = null
        navigator.vibrate?.(12)
        onLongPress()
      }, LONG_PRESS_MS)
    },
    onPointerMove: (event: ReactPointerEvent) => {
      if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 8) cancel()
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu: (event: { preventDefault: () => void }) => {
      event.preventDefault()
      if (!fired.current) { cancel(); fired.current = true; onLongPress() }
    },
    /** True once if the click that follows was the end of a long press. */
    consumeLongPress: () => { const value = fired.current; fired.current = false; return value },
  }
}

function ChatThreadRow({ thread, language, previewText, onOpen, onPreview }: { thread: ChatThread; language: string; previewText: (message: ChatThread['lastMessage']) => string; onOpen: () => void; onPreview: () => void }) {
  const { t } = useTranslation()
  const { consumeLongPress, ...handlers } = useLongPress(onPreview)
  return (
    <button type="button" className={`chat-thread-row${thread.unreadCount > 0 ? ' unread' : ''}`} {...handlers} onClick={() => { if (!consumeLongPress()) onOpen() }}>
      <ChatAvatar pictureUrl={thread.pictureUrl} channel="line" />
      <span className="chat-thread-main">
        <span className="chat-thread-top">
          <strong className="chat-thread-name">{thread.displayName || t('chat.unknownCustomer')}</strong>
          <time className="chat-thread-time" dateTime={new Date(thread.lastMessage.timestamp).toISOString()}>{formatThreadTime(thread.lastMessage.timestamp, language)}</time>
        </span>
        <span className="chat-thread-bottom">
          <span className="chat-thread-preview">{previewText(thread.lastMessage)}</span>
          {thread.unreadCount > 0 && <span className="chat-unread-pill" aria-label={t('chat.unreadCount', { count: thread.unreadCount })}>{thread.unreadCount > 99 ? '99+' : thread.unreadCount}</span>}
        </span>
      </span>
    </button>
  )
}

const PREVIEW_LIMIT = 30

/** Recent messages of one chat. Only reads them: the chat stays unread until it is opened. */
function ChatPreviewSheet({ thread, onOpen, onClose }: { thread: ChatThread; onOpen: () => void; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'th'
  const [messages, setMessages] = useState<ChatMessage[] | null>(null)
  const [failed, setFailed] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetch(`/api/line-chat?userId=${encodeURIComponent(thread.lineUserId)}&limit=${PREVIEW_LIMIT}`, { credentials: 'include', cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const data = await response.json() as { messages: ChatMessage[] }
        setMessages(data.messages)
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [thread.lineUserId])

  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [messages])

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="modal-backdrop chat-peek-backdrop" onClick={onClose}>
      <div className="chat-peek" role="dialog" aria-modal="true" aria-labelledby="chat-peek-name" onClick={(event) => event.stopPropagation()}>
        <header className="chat-peek-header">
          <ChatAvatar pictureUrl={thread.pictureUrl} channel="line" />
          <div>
            <strong id="chat-peek-name">{thread.displayName || t('chat.unknownCustomer')}</strong>
            <small>{thread.unreadCount > 0 ? t('chat.peekStillUnread', { count: thread.unreadCount }) : t('chat.peekRead')}</small>
          </div>
          <button type="button" className="modal-close" aria-label={t('chat.peekClose')} onClick={onClose}><X size={18} /></button>
        </header>
        <div className="chat-peek-body" ref={listRef}>
          {failed ? <p className="sheet-message">{t('chat.loadError')}</p>
            : !messages ? <div className="chat-peek-loading"><LoaderCircle size={22} className="animate-spin" /></div>
              : <ol className="chat-message-list">
                {messages.map((message, index) => {
                  const previous = messages[index - 1]
                  const newDay = !previous || !sameDay(new Date(previous.timestamp), new Date(message.timestamp))
                  const media = !message.unsent && (message.type === 'sticker' || message.type === 'image' || message.type === 'video')
                  return (
                    <Fragment key={message.messageId}>
                      {newDay && <li className="chat-day-divider"><span>{dayLabel(message.timestamp, language, t)}</span></li>}
                      <li className={`chat-message ${message.sender === 'admin' ? 'mine' : 'theirs'}`}>
                        <div className={`chat-bubble${media ? ' media' : ''}`}><MessageBody message={message} onOpenImage={() => {}} /></div>
                        <div className="chat-message-meta"><time>{new Date(message.timestamp).toLocaleTimeString(language === 'th' ? 'th-TH' : 'en-US', { hour: '2-digit', minute: '2-digit' })}</time></div>
                      </li>
                    </Fragment>
                  )
                })}
              </ol>}
        </div>
        <footer className="chat-peek-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('chat.peekClose')}</button>
          <button type="button" className="btn btn-primary" onClick={onOpen}>{t('chat.peekOpen')}</button>
        </footer>
      </div>
    </div>
  )
}

export function ChatInboxPage() {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'th'
  const navigate = useNavigate()
  const { threads, loaded, error, refreshThreads, totalUnread } = useChat()
  const previewText = usePreviewText()
  const [query, setQuery] = useState('')
  const [unreadOnly, setUnreadOnly] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [peekId, setPeekId] = useState('')
  const peekThread = threads.find((thread) => thread.lineUserId === peekId)

  const visibleThreads = useMemo(() => {
    const key = query.trim().toLocaleLowerCase()
    const looseKey = normalizeLineName(query)
    return threads.filter((thread) => {
      if (unreadOnly && thread.unreadCount === 0) return false
      if (!key) return true
      return thread.displayName.toLocaleLowerCase().includes(key)
        || (looseKey !== '' && normalizeLineName(thread.displayName).includes(looseKey))
        || (thread.lastMessage.type === 'text' && thread.lastMessage.text.toLocaleLowerCase().includes(key))
    })
  }, [threads, query, unreadOnly])

  const refresh = async () => {
    setRefreshing(true)
    await refreshThreads()
    setRefreshing(false)
  }

  return (
    <section className="app-screen chat-screen" aria-label={t('chat.title')}>
      <ScreenHeader title={t('chat.title')} actions={<button type="button" className="icon-button" aria-label={t('chat.refresh')} onClick={() => void refresh()} disabled={refreshing}>{refreshing ? <LoaderCircle size={22} className="animate-spin" /> : <RefreshCw size={22} />}</button>} />
      <div className="screen-surface">
        <div className="surface-scroll">
          <NotificationPrompt />
          <div className="chat-inbox-controls">
            <label className="search-field">
              <Search size={18} />
              <span className="sr-only">{t('chat.search')}</span>
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('chat.search')} />
              {query && <button type="button" className="chat-search-clear" aria-label={t('chat.clearSearch')} onClick={() => setQuery('')}><X size={16} /></button>}
            </label>
            <div className="pill-row chat-filter-row" role="group" aria-label={t('chat.filter')}>
              <button type="button" className="pill" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>{t('chat.all')}<span className="pill-count">{threads.length}</span></button>
              <button type="button" className="pill" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>{t('chat.unreadOnly')}<span className="pill-count">{totalUnread}</span></button>
            </div>
          </div>

          {error && <div className="sheet-error" role="alert">{t('chat.loadError')} <button type="button" onClick={() => void refresh()}>{t('sheet.retry')}</button></div>}
          {!loaded && <div className="chat-thread-list" aria-busy="true" aria-label={t('chat.loading')}>
            {Array.from({ length: 6 }, (_, index) => <div className="chat-thread-row" key={index} aria-hidden="true"><SkeletonLine className="size-[52px] rounded-full" /><div className="grid flex-1 gap-2"><SkeletonLine className="h-4 w-1/2" /><SkeletonLine className="h-3 w-3/4" /></div></div>)}
          </div>}
          {loaded && !error && threads.length === 0 && <div className="chat-empty"><MessageCircle size={34} /><p>{t('chat.empty')}</p></div>}
          {loaded && threads.length > 0 && visibleThreads.length === 0 && <p className="sheet-message">{unreadOnly && !query ? t('chat.noUnread') : t('chat.noMatch')}</p>}

          <ul className="chat-thread-list">
            {visibleThreads.map((thread: ChatThread) => (
              <li key={thread.lineUserId}>
                <ChatThreadRow thread={thread} language={language} previewText={previewText} onOpen={() => navigate(`/admin/chat/${encodeURIComponent(thread.lineUserId)}`)} onPreview={() => setPeekId(thread.lineUserId)} />
              </li>
            ))}
          </ul>
        </div>
      </div>
      {peekThread && <ChatPreviewSheet thread={peekThread} onClose={() => setPeekId('')} onOpen={() => navigate(`/admin/chat/${encodeURIComponent(peekThread.lineUserId)}`)} />}
      <BottomNavigation />
    </section>
  )
}

function MessageBody({ message, onOpenImage }: { message: ChatMessage; onOpenImage: (src: string) => void }) {
  const { t } = useTranslation()
  const payload = message.payload ?? {}
  const text = (value: unknown) => typeof value === 'string' ? value : ''
  if (message.unsent) return <p className="chat-bubble-text chat-unsent">{t('chat.unsent')}</p>
  if (message.type === 'text') return <p className="chat-bubble-text">{message.text}</p>
  if (message.type === 'sticker') {
    const stickerId = text(payload.stickerId)
    return stickerId
      ? <img className="chat-sticker" src={`https://stickershop.line-scdn.net/stickershop/v1/sticker/${encodeURIComponent(stickerId)}/iPhone/sticker@2x.png`} alt={t('chat.preview.sticker')} loading="lazy" />
      : <p className="chat-bubble-text">{t('chat.preview.sticker')}</p>
  }
  if (message.type === 'image') {
    const preview = text(payload.previewImageUrl) || chatContentUrl(message.messageId)
    const full = text(payload.originalContentUrl) || preview
    return <button type="button" className="chat-media-button" onClick={() => onOpenImage(full)} aria-label={t('chat.openImage')}><img className="chat-image" src={preview} alt="" loading="lazy" /></button>
  }
  if (message.type === 'video') {
    const source = text(payload.originalContentUrl) || chatContentUrl(message.messageId)
    return <video className="chat-video" src={source} poster={text(payload.previewImageUrl) || undefined} controls preload="metadata" playsInline />
  }
  if (message.type === 'audio') {
    return <audio className="chat-audio" src={text(payload.originalContentUrl) || chatContentUrl(message.messageId)} controls preload="none" />
  }
  if (message.type === 'location') {
    const latitude = Number(payload.latitude)
    const longitude = Number(payload.longitude)
    const href = `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`
    return <a className="chat-attachment" href={href} target="_blank" rel="noreferrer"><MapPin size={18} /><span><strong>{message.text || t('chat.preview.location')}</strong><small>{t('chat.openMap')}</small></span></a>
  }
  if (message.type === 'file') {
    return <a className="chat-attachment" href={chatContentUrl(message.messageId)} target="_blank" rel="noreferrer"><FileText size={18} /><span><strong>{message.text || t('chat.preview.file')}</strong><small>{t('chat.openFile')}</small></span></a>
  }
  return <p className="chat-bubble-text chat-unsent">{t('chat.preview.unknown')}</p>
}

type SlipResult = { status: string; bank?: string; transRef?: string; reason?: string; amount?: number; orderId?: string; sheetId?: string; orderLabel?: string }

function slipOf(message: ChatMessage): SlipResult | null {
  const slip = message.payload?.slip as SlipResult | undefined
  return slip && typeof slip === 'object' && typeof slip.status === 'string' && slip.status !== 'notSlip' ? slip : null
}

const SLIP_PROBLEMS = ['duplicate', 'invalid', 'wrongReceiver']
const SLIP_STATUSES = [...SLIP_PROBLEMS, 'repeated', 'unchecked', 'quota', 'retry', 'error']
const SLIP_REASONS = ['noOrder', 'manyOrders', 'amountMismatch', 'saveFailed']

/** What the bank slip check found, under the customer's photo. `orders` are the ones the payment may belong to. */
function SlipNote({ slip, orders }: { slip: SlipResult; orders: ChatOrderRef[] }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const amount = slip.amount ? formatBaht(slip.amount) : ''
  if (slip.status === 'paid') {
    return (
      <div className="slip-note good">
        <Check size={15} aria-hidden="true" /><span><strong>{t('slip.paid', { amount })}</strong>{slip.orderLabel && <small>{slip.orderLabel}</small>}</span>
        {slip.sheetId && slip.orderId && <button type="button" onClick={() => navigate(`/admin/sheets/${slip.sheetId}/orders/${slip.orderId}`, { state: { from: 'chat' } })}>{t('slip.openOrder')}</button>}
      </div>
    )
  }
  const real = slip.status === 'valid'
  const from = slip.bank && slip.transRef ? t('slip.from', { bank: t(`slip.banks.${slip.bank}`, { defaultValue: slip.bank }), ref: slip.transRef }) : ''
  const label = real ? t(`slip.reason.${SLIP_REASONS.includes(slip.reason ?? '') ? slip.reason : 'saveFailed'}`) : t(`slip.${SLIP_STATUSES.includes(slip.status) ? slip.status : 'error'}`)
  return (
    <div className={`slip-note ${SLIP_PROBLEMS.includes(slip.status) ? 'bad' : 'warn'}`}>
      <AlertTriangle size={15} aria-hidden="true" /><span><strong>{label}{amount && t('slip.amount', { amount })}</strong>{real && <small>{t('slip.addYourself')}</small>}{from && <small>{from}</small>}
        {!SLIP_PROBLEMS.includes(slip.status) && orders.length > 0 && <span className="slip-orders">{orders.slice(0, 4).map(({ sheetId, order }) => (
          <button type="button" key={`${sheetId}-${order.id}`} onClick={() => navigate(`/admin/sheets/${sheetId}/orders/${order.id}`, { state: { from: 'chat', recordPayment: true } })}>
            <span>{order.lines.map((line) => line.itemName).filter(Boolean).join(', ') || t('slip.openOrder')}</span>{t('pay.owes', { amount: formatBaht(owedOn(order)) })}<ChevronRight size={14} aria-hidden="true" />
          </button>
        ))}</span>}
      </span>
    </div>
  )
}

function dayLabel(timestamp: number, language: string, t: (key: string) => string) {
  const date = new Date(timestamp)
  const now = new Date()
  if (sameDay(date, now)) return t('chat.today')
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (sameDay(date, yesterday)) return t('chat.yesterday')
  return date.toLocaleDateString(language, { weekday: 'short', day: 'numeric', month: 'short', year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric' })
}

function imageSource(message: ChatMessage) {
  const payload = (message.payload ?? {}) as Record<string, unknown>
  return (typeof payload.previewImageUrl === 'string' && payload.previewImageUrl) || chatContentUrl(message.messageId)
}

/** A customer message: long press (or right click, or the ⋯ button on a computer) opens its actions. */
function PressableMessage({ onMenu, label, children }: { onMenu: () => void; label: string; children: ReactNode }) {
  const press = useLongPress(onMenu)
  const { consumeLongPress, ...handlers } = press
  return (
    <div className="chat-pressable" {...handlers} onClickCapture={(event) => { if (consumeLongPress()) { event.preventDefault(); event.stopPropagation() } }}>
      {children}
      <button type="button" className="chat-message-more" aria-label={label} onClick={onMenu}><MoreHorizontal size={16} /></button>
    </div>
  )
}

/** Sets a customer's message as the delivery address of one or more of their open orders. */
function AddressFromMessage({ message, orders, onClose, onSave }: { message: ChatMessage; orders: ChatOrderRef[]; onClose: () => void; onSave: (refs: ChatOrderRef[], address: OrderAddress) => Promise<void> }) {
  const { t } = useTranslation()
  const open = orders.filter(({ order }) => { const flow = flowOf(order); return !flow.cancelled && stepRank(flow.step) < stepRank('shipped') })
  const [address, setAddress] = useState<OrderAddress>(() => parseAddress(message.text))
  const [picked, setPicked] = useState<string[]>(() => {
    const missing = open.filter(({ order }) => !flowOf(order).address?.text)
    return (missing.length ? missing : open.slice(0, 1)).map(({ order }) => order.id)
  })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const save = async () => {
    if (saving || !address.text.trim()) return
    setSaving(true)
    setError('')
    try {
      await onSave(open.filter(({ order }) => picked.includes(order.id)), { name: address.name.trim(), phone: address.phone.trim(), text: address.text.trim() })
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('address.saveError'))
    } finally {
      setSaving(false)
    }
  }
  return (
    <ActionSheet title={t('address.fromChat')} onClose={() => { if (!saving) onClose() }} labelId="address-from-chat">
      <div className="order-form stock-form">
        <p className="stock-hint">{t('address.checkParsed')}</p>
        <AddressFields value={address} onChange={setAddress} />
        <fieldset className="address-orders">
          <legend className="field-label">{t('address.forOrders')}</legend>
          {open.length === 0 && <p className="stock-hint">{t('address.noOpenOrders')}</p>}
          {open.map(({ sheetId, sheetLabel, order }) => {
            const has = flowOf(order).address?.text
            return (
              <label key={`${sheetId}-${order.id}`} className="check-row">
                <input type="checkbox" checked={picked.includes(order.id)} onChange={(event) => setPicked((current) => event.target.checked ? [...current, order.id] : current.filter((id) => id !== order.id))} />
                <span><strong>{order.lines.map((line) => line.itemName).filter(Boolean).join(', ') || order.lineName}</strong><small>{sheetLabel} · ฿{formatBaht(order.totalSales)}{has ? ` · ${t('address.replaces')}` : ''}</small></span>
              </label>
            )
          })}
        </fieldset>
        <p className="stock-hint">{t('address.remembered')}</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="modal-actions stock-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={saving}>{t('createOrder.cancel')}</button>
          <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving || !address.text.trim()}>{saving ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}{picked.length ? t('address.saveToOrders', { count: picked.length }) : t('address.saveToCustomer')}</button>
        </footer>
      </div>
    </ActionSheet>
  )
}

function CustomerOrdersBanner({ orders }: { orders: ChatOrderRef[] }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  if (orders.length === 0) return null
  const balanceDue = orders.reduce((sum, ref) => sum + owedOn(ref.order), 0)
  return (
    <section className={`chat-orders-banner${open ? ' open' : ''}`}>
      <button type="button" className="chat-orders-summary" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <ShoppingBag size={17} />
        <span>{t('chat.orderCount', { count: orders.length })}</span>
        {balanceDue > 0 ? <strong className="chat-balance-due">{t('chat.balanceDue', { amount: formatBaht(balanceDue) })}</strong> : <strong className="chat-balance-clear">{t('chat.allPaid')}</strong>}
        <ChevronRight size={16} className="chat-orders-chevron" />
      </button>
      {open && <ul className="chat-orders-list">
        {orders.map(({ sheetId, sheetLabel, order }) => (
          <li key={`${sheetId}-${order.id}`}>
            <button type="button" onClick={() => navigate(`/admin/sheets/${sheetId}/orders/${order.id}`, { state: { from: 'chat' } })}>
              <span className="chat-order-main">
                <strong>{order.lines.map((line) => line.itemName).filter(Boolean).join(', ') || order.customerName || order.lineName}</strong>
                <small>{[sheetLabel, order.paymentStatus && paymentStatusLabel(order.paymentStatus, t), order.shippingStatus && shippingStatusLabel(order.shippingStatus, t)].filter(Boolean).join(' · ')}</small>
              </span>
              <span className="chat-order-amounts">
                <strong>฿{formatBaht(flowOf(order).cancelled ? order.totalSales : orderMoney(order).due)}</strong>
                {owedOn(order) > 0 && <small>{t('pay.owes', { amount: formatBaht(owedOn(order)) })}</small>}
              </span>
            </button>
          </li>
        ))}
      </ul>}
    </section>
  )
}

export function ChatThreadPage({ userId, orders, onCreateOrder, onSetAddress }: {
  userId: string
  orders: ChatOrderRef[]
  /** `address` is the one the customer last typed in this chat, if any. */
  onCreateOrder: (contact: ChatContact, address: OrderAddress | null) => void
  /** Saves an address taken from a message to the chosen orders and to the customer. */
  onSetAddress: (refs: ChatOrderRef[], address: OrderAddress) => Promise<void>
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'th'
  const navigate = useNavigate()
  const location = useLocation()
  const cameFromOrder = (location.state as { from?: string } | null)?.from === 'order'
  const { threads } = useChat()
  const { messages, contact: loadedContact, hasOlder, loading, loadingOlder, error, loadOlder, send, discard, reload } = useChatThread(userId)
  const thread = threads.find((item) => item.lineUserId === userId)
  const contact: ChatContact = loadedContact ?? { lineUserId: userId, displayName: thread?.displayName ?? '', pictureUrl: thread?.pictureUrl ?? '' }
  const [draft, setDraft] = useState('')
  const [quickOpen, setQuickOpen] = useState(false)
  const [previewImage, setPreviewImage] = useState('')
  const [menuMessage, setMenuMessage] = useState<ChatMessage | null>(null)
  const [addressMessage, setAddressMessage] = useState<ChatMessage | null>(null)
  const [productImage, setProductImage] = useState<string | null>(null)
  const [preparingProduct, setPreparingProduct] = useState(false)
  const { save: saveProduct } = useProducts()
  const [toast, setToast] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const listRef = useRef<HTMLOListElement>(null)
  const stickToBottom = useRef(true)
  const lastScrollTop = useRef(0)
  const olderAnchor = useRef<number | null>(null)

  const showToast = (text: string) => { setToast(text); window.setTimeout(() => setToast(''), 2500) }
  /** Turns a customer's photo into a new product: the photo is downscaled the same way as an uploaded one. */
  const productFromImage = async (message: ChatMessage) => {
    setMenuMessage(null)
    setPreparingProduct(true)
    try {
      const response = await fetch(chatContentUrl(message.messageId), { credentials: 'include' })
      if (!response.ok) throw new Error('image')
      const blob = await response.blob()
      setProductImage(await imageToDataUrl(new File([blob], 'chat-image', { type: blob.type || 'image/jpeg' })))
    } catch {
      showToast(t('chat.productImageError'))
    } finally {
      setPreparingProduct(false)
    }
  }

  const customerOrders = useMemo(() => {
    const nameKey = normalizeLineName(contact.displayName)
    return orders
      .filter(({ order }) => order.lineUserId ? order.lineUserId === userId : nameKey !== '' && normalizeLineName(order.lineName) === nameKey)
      .sort((a, b) => b.sortTime - a.sortTime)
  }, [orders, contact.displayName, userId])

  const owingOrders = useMemo(() => customerOrders.filter(({ order }) => owedOn(order) > 0), [customerOrders])
  const savedAddresses = useMemo(() => new Set(customerOrders.map(({ order }) => flowOf(order).address?.text).filter(Boolean)), [customerOrders])

  // Ready-made messages filled in from this customer's orders; each goes into the box to check before sending.
  // Orders matched only by name may belong to someone else, so their money and tracking numbers are left out.
  const orderReplies = useMemo(() => {
    const own = customerOrders.map(({ order }) => order).filter((order) => order.lineUserId === userId && !flowOf(order).cancelled)
    const sent = own.find((order) => order.trackingNo?.trim())
    return [
      { key: 'quickPayment', text: buildPaymentMessage(own) },
      { key: 'quickTracking', text: sent ? buildTrackingMessage(sent) : '' },
      { key: 'quickSummary', text: own[0] ? buildOrderSummaryMessage(own[0]) : '' },
    ].filter((reply) => reply.text)
  }, [customerOrders, userId])
  const insertReply = (text: string) => {
    setDraft((current) => current ? `${current} ${text}` : text)
    setQuickOpen(false)
    textareaRef.current?.focus()
  }

  // Keep the view at the newest message, unless the admin scrolled up to read older ones.
  useLayoutEffect(() => {
    const root = scrollRef.current
    if (!root) return
    if (olderAnchor.current !== null) {
      root.scrollTop = root.scrollHeight - olderAnchor.current
      olderAnchor.current = null
      return
    }
    if (stickToBottom.current) root.scrollTop = root.scrollHeight
  }, [messages])

  // Photos get their height only once loaded, and the keyboard shrinks the list; stay at the newest message through both.
  useEffect(() => {
    const root = scrollRef.current
    const list = listRef.current
    if (!root || !list || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => { if (stickToBottom.current) root.scrollTop = root.scrollHeight })
    observer.observe(root)
    observer.observe(list)
    return () => observer.disconnect()
  }, [])

  const onScroll = () => {
    const root = scrollRef.current
    if (!root) return
    // Only scrolling up leaves the newest message; a photo that grows the list must not count as that.
    if (root.scrollHeight - root.scrollTop - root.clientHeight < 80) stickToBottom.current = true
    else if (root.scrollTop < lastScrollTop.current) stickToBottom.current = false
    lastScrollTop.current = root.scrollTop
  }

  const requestOlder = () => {
    const root = scrollRef.current
    if (root) olderAnchor.current = root.scrollHeight - root.scrollTop
    void loadOlder()
  }

  // Grow the composer with its text, up to the CSS max height.
  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea) return
    textarea.style.height = 'auto'
    textarea.style.height = `${textarea.scrollHeight}px`
  }, [draft])

  const submit = () => {
    const text = draft.trim()
    if (!text || text.length > MAX_MESSAGE_LENGTH) return
    stickToBottom.current = true
    setDraft('')
    setQuickOpen(false)
    void send(text)
    textareaRef.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // On a desktop keyboard Enter sends and Shift+Enter adds a line; on phones Enter always adds a line.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    if (!window.matchMedia('(pointer: fine)').matches) return
    event.preventDefault()
    submit()
  }

  const name = contact.displayName || t('chat.unknownCustomer')

  return (
    <section className="app-screen chat-screen chat-thread-screen" aria-label={t('chat.threadWith', { name })}>
      <header className="screen-header chat-thread-header">
        <div className="screen-header-row">
          <button type="button" className="icon-button screen-back" onClick={() => { if (cameFromOrder) navigate(-1); else navigate('/admin/chat') }} aria-label={t(cameFromOrder ? 'chat.backToOrder' : 'chat.back')}><ChevronLeft size={24} strokeWidth={2.4} /></button>
          <ChatAvatar pictureUrl={contact.pictureUrl} className="small" channel="line" />
          <div className="screen-heading"><h1 className="chat-thread-title">{name}</h1></div>
          <div className="screen-header-actions">
            <button type="button" className="chat-create-order btn btn-primary btn-sm" onClick={() => onCreateOrder(contact, latestAddress(messages))}><ShoppingBag size={15} /><span>{t('chat.createOrder')}</span></button>
          </div>
        </div>
      </header>
      <CustomerOrdersBanner orders={customerOrders} />

      <div className="screen-surface chat-thread-surface">
        <div className="surface-scroll chat-message-scroll" ref={scrollRef} onScroll={onScroll}>
          {hasOlder && <button type="button" className="chat-load-earlier" onClick={requestOlder} disabled={loadingOlder}>{loadingOlder ? <LoaderCircle size={14} className="animate-spin" /> : <Clock3 size={14} />}{loadingOlder ? t('chat.loadingEarlier') : t('chat.loadEarlier')}</button>}
          {loading && messages.length === 0 && <div className="chat-message-skeleton" aria-busy="true" aria-label={t('chat.loading')}>{Array.from({ length: 5 }, (_, index) => <SkeletonLine key={index} className={`h-10 rounded-2xl ${index % 2 ? 'w-1/2 self-end' : 'w-2/3'}`} />)}</div>}
          {error && messages.length === 0 && <div className="sheet-error" role="alert">{t('chat.loadError')} <button type="button" onClick={() => void reload()}>{t('sheet.retry')}</button></div>}
          {!loading && !error && messages.length === 0 && <div className="chat-empty"><MessageCircle size={30} /><p>{t('chat.noMessages')}</p></div>}

          <ol className="chat-message-list" ref={listRef}>
            {messages.map((message, index) => {
              const previous = messages[index - 1]
              const newDay = !previous || !sameDay(new Date(previous.timestamp), new Date(message.timestamp))
              const mine = message.sender === 'admin'
              const media = !message.unsent && (message.type === 'sticker' || message.type === 'image' || message.type === 'video')
              return (
                <Fragment key={message.messageId}>
                  {newDay && <li className="chat-day-divider"><span>{dayLabel(message.timestamp, language, t)}</span></li>}
                  <li className={`chat-message ${mine ? 'mine' : 'theirs'}${message.pending ? ' pending' : ''}${message.failed ? ' failed' : ''}`}>
                    {!mine && !message.unsent && ((message.type === 'text' && message.text) || message.type === 'image')
                      ? <PressableMessage onMenu={() => setMenuMessage(message)} label={t('chat.messageActions')}>
                        <div className={`chat-bubble${media ? ' media' : ''}`}><MessageBody message={message} onOpenImage={setPreviewImage} /></div>
                      </PressableMessage>
                      : <div className={`chat-bubble${media ? ' media' : ''}`}>
                        <MessageBody message={message} onOpenImage={setPreviewImage} />
                      </div>}
                    {!mine && !message.unsent && slipOf(message) && <SlipNote slip={slipOf(message)!} orders={owingOrders} />}
                    {!mine && !message.unsent && message.type === 'text' && looksLikeAddress(message.text) && !savedAddresses.has(parseAddress(message.text).text) && <button type="button" className="chat-address-chip" onClick={() => setAddressMessage(message)}><MapPin size={15} aria-hidden="true" />{t('address.setFromMessage')}</button>}
                    <div className="chat-message-meta">
                      {message.pending ? <span className="chat-sending"><LoaderCircle size={11} className="animate-spin" />{t('chat.sending')}</span>
                        : <time dateTime={new Date(message.timestamp).toISOString()}>{new Date(message.timestamp).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })}</time>}
                    </div>
                    {message.failed && <div className="chat-failed" role="alert">
                      <AlertCircle size={14} /><span>{t('chat.failed')}</span>
                      <button type="button" onClick={() => void send(message.text, message.messageId)}><RotateCw size={13} />{t('chat.retry')}</button>
                      <button type="button" onClick={() => discard(message.messageId)}><Trash2 size={13} />{t('chat.discard')}</button>
                    </div>}
                  </li>
                </Fragment>
              )
            })}
          </ol>
        </div>

        <form className="chat-composer" onSubmit={(event) => { event.preventDefault(); submit() }}>
          {quickOpen && <ul className="chat-quick-replies" role="menu" aria-label={t('chat.quickReplies')}>
            {orderReplies.map((reply) => (
              <li key={reply.key}><button type="button" role="menuitem" className="from-order" onClick={() => insertReply(reply.text)}><strong>{t(`chat.${reply.key}`)}</strong><small>{reply.text}</small></button></li>
            ))}
            {QUICK_REPLY_KEYS.map((key) => (
              <li key={key}><button type="button" role="menuitem" onClick={() => insertReply(t(`chat.quick.${key}`))}>{t(`chat.quick.${key}`)}</button></li>
            ))}
          </ul>}
          <button type="button" className={`icon-button chat-quick-toggle${quickOpen ? ' is-active' : ''}`} aria-label={t('chat.quickReplies')} aria-expanded={quickOpen} onClick={() => setQuickOpen((value) => !value)}><MessageSquareText size={21} /></button>
          <label className="chat-input">
            <span className="sr-only">{t('chat.composerPlaceholder')}</span>
            <textarea ref={textareaRef} rows={1} value={draft} maxLength={MAX_MESSAGE_LENGTH} placeholder={t('chat.composerPlaceholder')} onChange={(event) => setDraft(event.target.value)} onKeyDown={onKeyDown} />
          </label>
          <button type="submit" className="chat-send" aria-label={t('chat.send')} disabled={!draft.trim()}><SendHorizontal size={20} /></button>
          {draft.length > MAX_MESSAGE_LENGTH - 200 && <small className="chat-char-count">{draft.length}/{MAX_MESSAGE_LENGTH}</small>}
        </form>
      </div>

      {menuMessage && <ActionSheet title={t('chat.messageActions')} onClose={() => setMenuMessage(null)} labelId="chat-message-menu">
        {menuMessage.type === 'image'
          ? <img className="action-sheet-image" src={imageSource(menuMessage)} alt="" />
          : <blockquote className="action-sheet-quote">{menuMessage.text}</blockquote>}
        <div className="action-sheet-list">
          {menuMessage.type === 'image'
            ? <button type="button" className="primary" onClick={() => void productFromImage(menuMessage)}><PackagePlus size={18} />{t('chat.productFromImage')}</button>
            : <>
              <button type="button" className="primary" onClick={() => { setAddressMessage(menuMessage); setMenuMessage(null) }}><MapPin size={18} />{t('address.setFromMessage')}</button>
              <button type="button" onClick={() => { void navigator.clipboard?.writeText(menuMessage.text).then(() => showToast(t('steps.copied'))); setMenuMessage(null) }}><Copy size={18} />{t('progress.copy')}</button>
            </>}
          <button type="button" onClick={() => { setMenuMessage(null); onCreateOrder(contact, latestAddress(messages)) }}><ShoppingBag size={18} />{t('chat.createOrder')}</button>
        </div>
      </ActionSheet>}
      {preparingProduct && <p className="app-toast app-toast-busy" role="status"><LoaderCircle size={15} className="animate-spin" />{t('createOrder.preparingImage')}</p>}
      {productImage !== null && <ProductDialog tab="all" initial={{ image: productImage }} onClose={() => setProductImage(null)} onSave={async (input) => { const saved = await saveProduct(input); showToast(t('chat.productSaved', { name: saved.name })); return saved }} />}
      {addressMessage && <AddressFromMessage message={addressMessage} orders={customerOrders} onClose={() => setAddressMessage(null)} onSave={async (refs, address) => { await onSetAddress(refs, address); setToast(t('address.saved')); window.setTimeout(() => setToast(''), 2500) }} />}
      {toast && <p className="app-toast" role="status">{toast}</p>}
      {previewImage && <div className="modal-backdrop image-preview-backdrop" role="dialog" aria-modal="true" aria-label={t('chat.preview.image')} onClick={() => setPreviewImage('')}>
        <button type="button" className="modal-close image-preview-close" aria-label={t('chat.closeImage')} onClick={() => setPreviewImage('')}><X size={20} /></button>
        <img className="chat-image-full" src={previewImage} alt="" />
      </div>}
    </section>
  )
}

