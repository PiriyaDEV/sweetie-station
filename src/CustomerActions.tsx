import { useState } from 'react'
import { LoaderCircle, MessageCircle, PackageCheck, SendHorizontal, Wallet } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { sendLineText } from './chat'
import { buildPaymentMessage, buildTrackingMessage } from './customerMessages'
import { useLineContactByName } from './lineContacts'
import type { SheetOrder } from './sheet'
import { ActionSheet } from './ui/ActionSheet'
import { confirmDiscard } from './ui/confirm'

/** Shows a ready-made message to check or edit, and sends it only when the admin presses Send. */
function SendMessageSheet({ title, name, initialText, lineUserId, onClose, onSent }: { title: string; name: string; initialText: string; lineUserId: string; onClose: () => void; onSent: () => void }) {
  const { t } = useTranslation()
  const [text, setText] = useState(initialText)
  // Kept for a retry of the same text, so LINE never delivers it twice; a changed text is a new message.
  const [clientId, setClientId] = useState(() => crypto.randomUUID())
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const close = async () => {
    if (sending || (text !== initialText && !await confirmDiscard(t('message.discard')))) return
    onClose()
  }
  const send = async () => {
    if (sending || !text.trim()) return
    setSending(true)
    setError('')
    try {
      await sendLineText(lineUserId, text.trim(), clientId)
      onSent()
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t('chat.failed'))
      setSending(false)
    }
  }
  return (
    <ActionSheet title={title} onClose={() => void close()} labelId="send-message-title">
      <div className="order-form stock-form send-message">
        <label><span className="field-label">{t('message.to', { name })}</span>
          <textarea rows={7} maxLength={5000} value={text} onChange={(event) => { setText(event.target.value); setClientId(crypto.randomUUID()) }} disabled={sending} />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <footer className="modal-actions stock-actions">
          <button type="button" className="btn btn-ghost" onClick={() => void close()} disabled={sending}>{t('createOrder.cancel')}</button>
          <button type="button" className="btn btn-primary" onClick={() => void send()} disabled={sending || !text.trim()}>{sending ? <LoaderCircle size={16} className="animate-spin" /> : <SendHorizontal size={16} />}{t('message.send')}</button>
        </footer>
      </div>
    </ActionSheet>
  )
}

export type CustomerMessage = 'payment' | 'tracking'

/** Chat, payment reminder and tracking number shortcuts on an order. */
export function CustomerActions({ order, sheet, onSheet: setSheet, onNotice }: { order: SheetOrder; sheet: CustomerMessage | null; onSheet: (sheet: CustomerMessage | null) => void; onNotice: (message: string) => void }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const contact = useLineContactByName(order.lineName, order.lineUserId)
  const chatId = order.lineUserId || contact?.lineUserId
  if (!chatId) return null
  // An order matched to a chat only by name may be someone else's, so ready-made messages need the saved LINE account.
  const payment = order.lineUserId ? buildPaymentMessage([order]) : ''
  const tracking = order.lineUserId ? buildTrackingMessage(order) : ''
  return (
    <div className="customer-actions">
      <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate(`/admin/chat/${encodeURIComponent(chatId)}`, { state: { from: 'order' } })}><MessageCircle size={16} />{t('message.openChat')}</button>
      {payment && <button type="button" className="btn btn-outline btn-sm" onClick={() => setSheet('payment')}><Wallet size={16} />{t('message.payment')}</button>}
      {tracking && <button type="button" className="btn btn-outline btn-sm" onClick={() => setSheet('tracking')}><PackageCheck size={16} />{t('message.tracking')}</button>}
      {sheet && <SendMessageSheet
        title={t(sheet === 'payment' ? 'message.payment' : 'message.tracking')}
        name={contact?.displayName || order.lineName}
        initialText={sheet === 'payment' ? payment : tracking}
        lineUserId={chatId}
        onClose={() => setSheet(null)}
        onSent={() => { setSheet(null); onNotice(t('message.sent')) }}
      />}
    </div>
  )
}
