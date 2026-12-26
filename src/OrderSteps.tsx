import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Ban, Check, ChevronDown, ClipboardCheck, Copy, Gift, LoaderCircle, MapPin, NotebookPen, PackageCheck, Pencil, Plane, Receipt, RotateCcw, SendHorizontal, ShoppingBag, Truck, Wallet, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { OrderAddress, OrderFlow, PaymentChannel, SheetOrder, ShipMethod } from './sheet'
import { Dropdown } from './ui/Dropdown'
import { confirmDelete } from './ui/confirm'
import { currentStep, DEFAULT_EMS_FEE, estimatedProfit, flowOf, foldedSteps as foldedStepsOf, hasPreorder, newPaymentId, orderMoney, packsInOneTap, PAYMENT_CHANNELS, stepBefore, stepBlockers, stepDone, stepRank, stepsFor, type StepKey } from './orderFlow'
import { cleanTrackingNo, trackingProblem } from './customerMessages'

function formatBaht(value: number, language: string) {
  return new Intl.NumberFormat(language === 'th' ? 'th-TH' : 'en-US', { maximumFractionDigits: 2 }).format(value)
}

const decimal = (value: string) => value.replace(',', '.').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1')

function MoneyField({ label, value, onChange, required, autoFocus, suffix = '฿', hint }: { label: string; value: string; onChange: (value: string) => void; required?: boolean; autoFocus?: boolean; suffix?: string; hint?: string }) {
  return (
    <label className="step-field">
      <span className="field-label">{label}{required && <> <span className="required-star">*</span></>}</span>
      <span className="money-input"><input inputMode="decimal" value={value} onChange={(event) => onChange(decimal(event.target.value))} required={required} autoFocus={autoFocus} /><span>{suffix}</span></span>
      {hint && <small>{hint}</small>}
    </label>
  )
}

const STEP_ICONS: Record<StepKey, ReactNode> = {
  ordered: <Receipt size={15} />, paid: <Wallet size={15} />, purchased: <ShoppingBag size={15} />, arrived: <Plane size={15} />,
  shipMethod: <Truck size={15} />, balance: <Wallet size={15} />, packed: <PackageCheck size={15} />, shipped: <Truck size={15} />, closed: <ClipboardCheck size={15} />,
}

const SHIP_METHODS: ShipMethod[] = ['registered', 'ems', 'grab']

/** Picks the shop account a payment came into. */
export function ChannelPicker({ value, onChange, variant = 'field', disabled }: { value: PaymentChannel | ''; onChange: (value: PaymentChannel | '') => void; variant?: 'field' | 'pill'; disabled?: boolean }) {
  const { t } = useTranslation()
  return (
    <Dropdown className={variant === 'field' ? 'field-trigger' : ''} variant={variant} value={value} disabled={disabled} aria-label={t('pay.channel')} onChange={(event) => onChange(event.target.value as PaymentChannel | '')}>
      <option value="">{t('pay.channelNone')}</option>
      {PAYMENT_CHANNELS.map((channel) => <option key={channel} value={channel}>{t(`pay.channels.${channel}`)}</option>)}
    </Dropdown>
  )
}

export function formatShipOn(value: string, language: string) {
  return new Date(`${value}T00:00:00`).toLocaleDateString(language === 'th' ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short' })
}

/** Edits the delivery address of an order; also used from the chat. */
export function AddressFields({ value, onChange, required = true }: { value: OrderAddress; onChange: (value: OrderAddress) => void; required?: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="address-fields">
      <div className="form-grid two-columns">
        <label><span className="field-label">{t('address.name')}</span><input value={value.name} maxLength={120} autoComplete="name" onChange={(event) => onChange({ ...value, name: event.target.value })} /></label>
        <label><span className="field-label">{t('address.phone')}</span><input type="tel" value={value.phone} maxLength={40} autoComplete="tel" onChange={(event) => onChange({ ...value, phone: event.target.value })} /></label>
      </div>
      <label><span className="field-label">{t('address.text')}{required && <> <span className="required-star">*</span></>}</span><textarea value={value.text} rows={3} maxLength={600} autoComplete="street-address" onChange={(event) => onChange({ ...value, text: event.target.value })} required={required} /></label>
    </div>
  )
}

export function ShipMethodPicker({ method, fee, onChange }: { method: ShipMethod; fee: string; onChange: (method: ShipMethod, fee: string) => void }) {
  const { t } = useTranslation()
  return (
    <div className="ship-picker">
      <div className="ship-options" role="radiogroup" aria-label={t('ship.label')}>
        {SHIP_METHODS.map((key) => (
          <button type="button" role="radio" key={key} aria-checked={method === key} className={method === key ? 'on' : ''} onClick={() => onChange(key, key === 'ems' ? (method === 'ems' ? fee : String(DEFAULT_EMS_FEE)) : '0')}>
            <strong>{t(`ship.${key}`)}</strong><small>{t(`ship.${key}Hint`)}</small>
          </button>
        ))}
      </div>
      {method === 'ems' && <MoneyField label={t('ship.fee')} value={fee} onChange={(value) => onChange('ems', value)} required />}
    </div>
  )
}

export function OrderSteps({ order, exchangeRate, saving, onSave, onSaveContactAddress, onSendTracking, dock, startWithPayment = false }: {
  order: SheetOrder
  /** Opens the payment form at once, for an order opened from a customer's slip. */
  startWithPayment?: boolean
  exchangeRate: number
  saving: boolean
  onSave: (next: SheetOrder) => Promise<boolean>
  onSaveContactAddress?: (address: OrderAddress) => void
  /** Opens the message with the tracking number for checking; given only when the order has a LINE account and a number. */
  onSendTracking?: () => void
  /** Bar at the bottom of the screen that holds the button for the current step. */
  dock?: HTMLElement | null
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage ?? 'th'
  const flow = flowOf(order)
  const money = orderMoney(order, flow)
  const steps = stepsFor(order, flow)
  const current = currentStep(order, flow)
  const preorder = hasPreorder(order)
  const [open, setOpen] = useState<StepKey | 'address' | 'extras' | 'cancel' | null>(startWithPayment && current === 'paid' ? 'paid' : null)
  const firstAmount = String(flow.depositRequired > 0 ? Math.min(flow.depositRequired, money.outstanding) : money.outstanding)
  const [amount, setAmount] = useState(startWithPayment ? firstAmount : '')
  const [note, setNote] = useState('')
  const [channel, setChannel] = useState<PaymentChannel | ''>('')
  const [refundChannel, setRefundChannel] = useState<PaymentChannel | ''>(() => flow.payments.findLast((payment) => payment.amount > 0)?.channel ?? '')
  const [orderNote, setOrderNote] = useState(flow.note)
  const [shipOn, setShipOn] = useState(flow.shipOn)
  const [postCost, setPostCost] = useState(() => flow.postCost == null ? '' : String(flow.postCost))
  const [costs, setCosts] = useState<string[]>(() => order.lines.map((line) => line.costRMB == null ? '' : String(line.costRMB)))
  const [rate, setRate] = useState(() => String(order.exchangeRate ?? exchangeRate))
  const [chinaShip, setChinaShip] = useState(() => flow.chinaShip == null ? '' : String(flow.chinaShip))
  const [intlShip, setIntlShip] = useState(() => flow.intlShip == null ? '' : String(flow.intlShip))
  const [method, setMethod] = useState<ShipMethod>(flow.shipMethod)
  const [fee, setFee] = useState(String(flow.shipFee))
  const [giftWrap, setGiftWrap] = useState(flow.giftWrap)
  const [checked, setChecked] = useState<boolean[]>(() => order.lines.map(() => false))
  const [giftWrapped, setGiftWrapped] = useState(Boolean(flow.giftWrapped))
  const [tracking, setTracking] = useState(order.trackingNo ?? '')
  const [trackingChecked, setTrackingChecked] = useState(false)
  const [address, setAddress] = useState<OrderAddress>(() => flow.address ?? { name: '', phone: '', text: '' })
  const [cancelReason, setCancelReason] = useState('')
  const [refund, setRefund] = useState(() => String(Math.max(0, money.paid)))
  const [restockPreorder, setRestockPreorder] = useState(true)
  const [copied, setCopied] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const addressRef = useRef<HTMLElement | null>(null)
  const currentRef = useRef<HTMLLIElement | null>(null)
  // The step is opened from the bar at the bottom, so bring its form into view.
  useEffect(() => {
    if (!open || open !== current) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    currentRef.current?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' })
  }, [open, current])
  // The address card sits below the steps; bring it into view when a step asks for it.
  useEffect(() => {
    if (open !== 'address' || !addressRef.current) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    addressRef.current.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
    addressRef.current.querySelector<HTMLTextAreaElement>('textarea')?.focus({ preventScroll: true })
  }, [open])

  const save = async (nextFlow: Partial<OrderFlow>, extra: Partial<SheetOrder> = {}) => {
    const ok = await onSave({ ...order, ...extra, flow: { ...flow, ...nextFlow } })
    if (ok) setOpen(null)
    return ok
  }
  const openStep = (key: StepKey) => {
    setOpen(key)
    if (key === 'paid') setAmount(firstAmount)
    if (key === 'balance') setAmount(String(money.outstanding))
    setNote('')
    setChannel('')
    setPostCost(flow.postCost == null ? '' : String(flow.postCost))
  }
  const openExtras = () => {
    setOrderNote(flow.note)
    setShipOn(flow.shipOn)
    setPostCost(flow.postCost == null ? '' : String(flow.postCost))
    setOpen('extras')
  }
  const postCostValue = postCost.trim() === '' ? null : Number(postCost) || 0
  const addPayment = (value: number) => save({ payments: [...flow.payments, { id: newPaymentId(), amount: value, at: Date.now(), note: note.trim(), channel }] })
  const removePayment = async (id: string) => {
    if (!await confirmDelete(t('pay.confirmRemove'), t('confirmUi.remove'))) return
    void save({ payments: flow.payments.filter((payment) => payment.id !== id) })
  }
  const preorderIndexes = order.lines.map((line, index) => line.fulfillment !== 'ready' ? index : -1).filter((index) => index >= 0)
  const purchaseReady = preorderIndexes.every((index) => costs[index]?.trim()) && Number(rate) > 0
  const blockerText = (key: StepKey) => stepBlockers(order, key, flow).filter((blocker) => blocker !== 'previous').map((blocker) => t(`steps.block.${blocker}`, { amount: formatBaht(money.outstanding, language) }))

  const trackingIssue = trackingProblem(tracking)
  const showTrackingError = trackingChecked && Boolean(tracking.trim()) && trackingIssue === 'invalid'

  const doneNote = (key: StepKey): ReactNode => {
    switch (key) {
      case 'ordered': return flow.depositRequired > 0 ? t('steps.depositAsked', { amount: formatBaht(flow.depositRequired, language) }) : null
      case 'paid': return t('steps.paidNote', { amount: formatBaht(money.paid, language) })
      case 'purchased': return t('steps.purchasedNote', { rate: formatBaht(order.exchangeRate ?? exchangeRate, language), ship: formatBaht(flow.chinaShip ?? 0, language) })
      case 'arrived': return t('steps.arrivedNote', { ship: formatBaht(flow.intlShip ?? 0, language) })
      case 'shipMethod': return `${t(`ship.${flow.shipMethod}`)}${flow.shipMethod === 'ems' ? ` ฿${formatBaht(flow.shipFee, language)}` : ''}${flow.giftWrap ? ` · ${t('gift.short')}` : ''}`
      case 'balance': return t('steps.balanceDone')
      case 'packed': return flow.giftWrap ? t('steps.packedGift') : null
      case 'shipped': return flow.shipMethod === 'grab' && !order.trackingNo ? t('steps.grabSent') : <>{t('steps.tracking')}: <strong className="tracking-no">{order.trackingNo || '—'}</strong>{order.trackingNo && <button type="button" className="progress-undo" onClick={() => { void navigator.clipboard?.writeText(order.trackingNo ?? '').then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500) }) }}><Copy size={12} />{copied ? t('steps.copied') : t('progress.copy')}</button>}</>
      case 'closed': return order.profitAmount === null ? null : t('steps.closedNote', { amount: formatBaht(order.profitAmount, language) })
    }
  }

  const body = (key: StepKey): ReactNode => {
    const blockers = blockerText(key)
    const busy = saving ? <LoaderCircle size={15} className="animate-spin" /> : <Check size={15} />
    const actions = (label: string, onConfirm: () => void, disabled = false) => (
      <div className="progress-actions">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(null)} disabled={saving}>{t('createOrder.cancel')}</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={disabled || saving} onClick={onConfirm}>{busy}{label}</button>
      </div>
    )
    if (open !== key) {
      return (
        <>
          {blockers.length > 0 && <ul className="step-blockers">{blockers.map((text) => <li key={text}><AlertTriangle size={14} aria-hidden="true" />{text}</li>)}</ul>}
        </>
      )
    }
    switch (key) {
      case 'paid':
      case 'balance':
        return <div className="progress-form">
          {key === 'balance' && <p>{t('steps.balanceIntro', { amount: formatBaht(money.outstanding, language) })}</p>}
          <MoneyField label={t('pay.amount')} value={amount} onChange={setAmount} required autoFocus hint={t('pay.dueHint', { due: formatBaht(money.due, language), paid: formatBaht(money.paid, language) })} />
          <div className="step-field"><span className="field-label">{t('pay.channel')}</span><ChannelPicker value={channel} onChange={setChannel} /></div>
          <label className="step-field"><span className="field-label">{t('pay.note')}</span><input value={note} maxLength={200} onChange={(event) => setNote(event.target.value)} placeholder={t('pay.notePlaceholder')} /></label>
          {actions(t('pay.save'), () => void addPayment(Number(amount)), !(Number(amount) > 0))}
        </div>
      case 'purchased':
        return <div className="progress-form">
          <p>{t('steps.costIntro')}</p>
          {preorderIndexes.map((index) => <MoneyField key={index} suffix="CNY" label={`${order.lines[index].itemName} × ${order.lines[index].quantity} · ${t('createOrder.costRMB')}`} value={costs[index] ?? ''} onChange={(value) => setCosts((current) => current.map((cost, costIndex) => costIndex === index ? value : cost))} required />)}
          <div className="form-grid two-columns">
            <MoneyField label={t('createOrder.exchangeRate')} suffix="฿/¥" value={rate} onChange={setRate} required />
            <MoneyField label={t('steps.chinaShip')} value={chinaShip} onChange={setChinaShip} />
          </div>
          {actions(t('steps.confirm.purchased'), () => void save(
            { step: 'purchased', chinaShip: Number(chinaShip) || 0 },
            { exchangeRate: Number(rate), lines: order.lines.map((line, index) => line.fulfillment === 'ready' ? line : { ...line, costRMB: Number(costs[index]) || 0 }) },
          ), !purchaseReady)}
        </div>
      case 'arrived':
        return <div className="progress-form">
          <MoneyField label={t('steps.intlShip')} value={intlShip} onChange={setIntlShip} autoFocus hint={t('steps.intlShipHint')} />
          {actions(t('steps.confirm.arrived'), () => void save({ step: 'arrived', intlShip: Number(intlShip) || 0 }))}
        </div>
      case 'shipMethod':
        return <div className="progress-form">
          <ShipMethodPicker method={method} fee={fee} onChange={(nextMethod, nextFee) => { setMethod(nextMethod); setFee(nextFee) }} />
          <label className="check-row"><input type="checkbox" checked={giftWrap} onChange={(event) => setGiftWrap(event.target.checked)} /><Gift size={16} aria-hidden="true" />{t('gift.label')}<small>{t('gift.free')}</small></label>
          <p className="step-sum">{t('steps.newTotal', { amount: formatBaht(money.net + (method === 'grab' ? 0 : Number(fee) || 0) - money.paid, language) })}</p>
          {actions(t('steps.confirm.shipMethod'), () => void save({ step: 'shipMethod', shipMethod: method, shipFee: method === 'grab' ? 0 : Number(fee) || 0, giftWrap }), method === 'ems' && fee === '')}
        </div>
      case 'packed':
        return <div className="progress-form">
          <p>{t('steps.packIntro')}</p>
          <ul className="pack-list">
            {order.lines.map((line, index) => <li key={index}><label className="check-row"><input type="checkbox" checked={checked[index] ?? false} onChange={(event) => setChecked((current) => current.map((value, valueIndex) => valueIndex === index ? event.target.checked : value))} />{line.itemName || t('detail.itemNumber', { number: index + 1 })}<small>× {line.quantity}</small></label></li>)}
            {flow.giftWrap && <li><label className="check-row gift"><input type="checkbox" checked={giftWrapped} onChange={(event) => setGiftWrapped(event.target.checked)} /><Gift size={16} aria-hidden="true" />{t('gift.done')}</label></li>}
          </ul>
          {actions(t('steps.confirm.packed'), () => void save({ step: 'packed', giftWrapped: flow.giftWrap ? true : flow.giftWrapped }), !checked.every(Boolean) || (flow.giftWrap && !giftWrapped))}
        </div>
      case 'shipped':
        return <div className="progress-form">
          {flow.shipMethod === 'grab'
            ? <p>{t('steps.grabIntro')}</p>
            : <label className="step-field"><span className="field-label">{t('steps.tracking')} <span className="required-star">*</span></span><input value={tracking} maxLength={120} autoFocus onChange={(event) => setTracking(event.target.value)} placeholder={t('progress.trackingPlaceholder')} autoCapitalize="characters" autoComplete="off" aria-invalid={showTrackingError} aria-describedby={trackingIssue ? 'tracking-hint' : undefined} onBlur={() => setTrackingChecked(true)} />{showTrackingError ? <small id="tracking-hint" className="form-error" role="alert">{t('tracking.invalid')}</small> : trackingIssue === 'notThaiPost' && <small id="tracking-hint">{t('tracking.notThaiPost')}</small>}</label>}
          {flow.shipMethod !== 'grab' && <MoneyField label={t('extras.postCost')} value={postCost} onChange={setPostCost} hint={t('extras.postCostHint')} />}
          {actions(t('steps.confirm.shipped'), () => void save({ step: 'shipped', postCost: flow.shipMethod === 'grab' ? flow.postCost : postCostValue }, { trackingNo: flow.shipMethod === 'grab' ? tracking.trim() : cleanTrackingNo(tracking) }), flow.shipMethod !== 'grab' && trackingIssue === 'invalid')}
        </div>
      case 'closed':
        return <div className="progress-form">
          {order.profitAmount === null && <p className="step-warning"><AlertTriangle size={14} aria-hidden="true" />{t('steps.closeMissingCost')}</p>}
          {actions(t('steps.confirm.closed'), () => void save({ step: 'closed' }))}
        </div>
      default:
        return null
    }
  }

  // Finished steps fold away, except the latest one, which can still be undone.
  const foldedSteps = foldedStepsOf(order, flow)
  const shownSteps = showDone ? steps : steps.filter((key) => !foldedSteps.includes(key))

  const currentBlockers = current ? stepBlockers(order, current, flow) : []
  const nextAction: { label: string; icon: ReactNode; run: () => void; title?: ReactNode; change?: () => void } | null = !current ? null
    : currentBlockers.includes('address') ? { label: t('address.add'), icon: <MapPin size={18} />, run: () => { setAddress(flow.address ?? { name: '', phone: '', text: '' }); setOpen('address') } }
      : currentBlockers.some((blocker) => blocker === 'balance' || blocker === 'payment') ? { label: t('pay.add'), icon: <Wallet size={18} />, run: () => openStep('paid') }
        // The delivery was already chosen in the order form, so it only needs a yes. Both of these can be undone.
        : current === 'shipMethod' ? { label: t('steps.confirm.shipMethod'), icon: <Check size={18} />, title: doneNote('shipMethod'), run: () => void save({ step: 'shipMethod' }), change: () => openStep('shipMethod') }
          : current === 'packed' && currentBlockers.length === 0 && packsInOneTap(order, flow) ? { label: t('steps.confirm.packed'), icon: STEP_ICONS.packed, run: () => void save({ step: 'packed' }) }
          : current === 'closed' && order.profitAmount !== null ? { label: t('steps.confirm.closed'), icon: STEP_ICONS.closed, run: () => void save({ step: 'closed' }) }
            : { label: t(`steps.do.${current}`), icon: STEP_ICONS[current], run: () => openStep(current) }

  if (flow.cancelled) {
    return (
      <section className="order-progress cancelled" aria-label={t('progress.title')}>
        <div className="order-progress-head"><Ban size={16} aria-hidden="true" /><strong>{t('cancel.done')}</strong></div>
        <p className="progress-note">{flow.cancelled.reason || t('cancel.noReason')} · {t('cancel.refunded', { amount: formatBaht(flow.cancelled.refund, language) })}{flow.restockedLotIds?.length ? ` · ${t('cancel.restocked')}` : ''}</p>
        {flow.note && <p className="address-text">{flow.note}</p>}
      </section>
    )
  }

  const est = estimatedProfit(order)
  return (
    <>
      <section className="order-progress" aria-label={t('progress.title')}>
        <div className="order-progress-head">
          <strong>{t('progress.title')}</strong>
          <span className={`fulfillment-tag ${preorder ? 'preorder' : 'ready'}`}>{t(preorder ? 'fulfillment.preorder' : 'fulfillment.ready')}</span>
          {saving && <LoaderCircle size={14} className="animate-spin" />}
        </div>
        {foldedSteps.length > 0 && <button type="button" className="progress-fold" aria-expanded={showDone} onClick={() => setShowDone((value) => !value)}><Check size={14} aria-hidden="true" /><span>{showDone ? t('steps.hideDone') : t('steps.showDone', { count: foldedSteps.length })}</span><ChevronDown size={16} aria-hidden="true" /></button>}
        <ol>
          {shownSteps.map((key) => {
            const done = stepDone(order, key, flow)
            const isCurrent = key === current
            const canUndo = done && key !== 'ordered' && key !== 'paid' && key !== 'balance' && flow.step === key
            return (
              <li key={key} ref={isCurrent ? currentRef : undefined} className={`${done ? 'done' : ''}${isCurrent ? ' current' : ''}`}>
                <span className="order-progress-dot" aria-hidden="true">{done ? <Check size={14} /> : STEP_ICONS[key]}</span>
                <div className="order-progress-body">
                  <span className="order-progress-title">{t(`steps.${key}`)}</span>
                  {done && <span className="progress-note">{doneNote(key)}{canUndo && <button type="button" className="progress-undo" disabled={saving} onClick={() => void save({ step: stepBefore(flow.step) })}><RotateCcw size={12} />{key === 'closed' ? t('steps.reopen') : t('progress.undo')}</button>}</span>}
                  {key === 'shipped' && done && flow.step === 'shipped' && onSendTracking && <button type="button" className="btn btn-outline btn-sm step-send-tracking" onClick={onSendTracking}><SendHorizontal size={15} />{t('tracking.sendToCustomer')}</button>}
                  {isCurrent && body(key)}
                </div>
              </li>
            )
          })}
        </ol>
      </section>

      <section className="order-money" aria-label={t('pay.title')}>
        <div className="money-row"><span>{t('pay.items')}</span><span className="num">฿{formatBaht(money.gross, language)}</span></div>
        {money.discount > 0 && <div className="money-row"><span>{t('pay.discount')}</span><span className="num">−฿{formatBaht(money.discount, language)}</span></div>}
        <div className="money-row"><span>{t(`ship.${flow.shipMethod}`)}{flow.shipMethod === 'grab' && <small>{t('ship.grabHint')}</small>}</span><span className="num">฿{formatBaht(money.shipFee, language)}</span></div>
        <div className="money-row total"><span>{t('pay.total')}</span><span className="num">฿{formatBaht(money.due, language)}</span></div>
        {flow.depositRequired > 0 && <div className="money-row muted"><span>{t('pay.depositRequired')}</span><span className="num">฿{formatBaht(flow.depositRequired, language)}</span></div>}
        {flow.payments.map((payment) => (
          <div className="money-row payment" key={payment.id}>
            <span>{payment.amount < 0 ? t('pay.refund') : t('pay.received')}{payment.at > 0 && <small>{new Date(payment.at).toLocaleDateString(language === 'th' ? 'th-TH' : 'en-GB', { day: 'numeric', month: 'short' })}{payment.note ? ` · ${payment.note}` : ''}</small>}<ChannelPicker variant="pill" value={payment.channel ?? ''} disabled={saving} onChange={(value) => void save({ payments: flow.payments.map((item) => item.id === payment.id ? { ...item, channel: value } : item) })} /></span>
            <span className="num">{payment.amount < 0 ? '−' : ''}฿{formatBaht(Math.abs(payment.amount), language)}{stepRank(flow.step) < stepRank('closed') && <button type="button" className="icon-button payment-remove" onClick={() => removePayment(payment.id)} aria-label={t('pay.remove')} disabled={saving}><X size={14} /></button>}</span>
          </div>
        ))}
        <div className={`money-row due${money.outstanding > 0 ? '' : ' clear'}`}><span>{money.outstanding > 0 ? t('pay.outstanding') : t('pay.clear')}</span><span className="num">฿{formatBaht(money.outstanding, language)}</span></div>
        {(flow.postCost ?? 0) > 0 && <div className="money-row muted"><span>{t('pay.postCost')}</span><span className="num">−฿{formatBaht(flow.postCost ?? 0, language)}</span></div>}
        {est !== null && <p className="money-estimate">{t('pay.estimate', { amount: formatBaht(est, language) })}</p>}
        {money.outstanding > 0 && current !== 'paid' && current !== 'balance' && open !== 'paid' && <button type="button" className="btn btn-outline btn-sm" onClick={() => openStep('paid')} disabled={saving}><Wallet size={15} />{t('pay.add')}</button>}
        {open === 'paid' && current !== 'paid' && body('paid')}
      </section>

      <section className="order-address" aria-label={t('address.title')} ref={addressRef}>
        <div className="order-address-head"><MapPin size={16} aria-hidden="true" /><strong>{t('address.title')}</strong>
          {open !== 'address' && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setAddress(flow.address ?? { name: '', phone: '', text: '' }); setOpen('address') }}><Pencil size={14} />{flow.address ? t('address.edit') : t('address.add')}</button>}
        </div>
        {open === 'address'
          ? <div className="progress-form">
            <AddressFields value={address} onChange={setAddress} />
            <p className="stock-hint">{t('address.chatTip')}</p>
            <div className="progress-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(null)} disabled={saving}>{t('createOrder.cancel')}</button>
              <button type="button" className="btn btn-primary btn-sm" disabled={saving || !address.text.trim()} onClick={() => { const clean = { name: address.name.trim(), phone: address.phone.trim(), text: address.text.trim() }; void save({ address: clean }).then((ok) => { if (ok) onSaveContactAddress?.(clean) }) }}>{saving ? <LoaderCircle size={15} className="animate-spin" /> : <Check size={15} />}{t('address.save')}</button>
            </div>
          </div>
          : flow.address
            ? <p className="address-text">{[flow.address.name, flow.address.phone].filter(Boolean).join(' · ')}{(flow.address.name || flow.address.phone) && <br />}{flow.address.text}</p>
            : <p className="stock-hint">{t('address.missing')}</p>}
      </section>

      <section className="order-address" aria-label={t('extras.title')}>
        <div className="order-address-head"><NotebookPen size={16} aria-hidden="true" /><strong>{t('extras.title')}</strong>
          {open !== 'extras' && <button type="button" className="btn btn-ghost btn-sm" onClick={openExtras}><Pencil size={14} />{t(flow.note || flow.shipOn ? 'extras.edit' : 'extras.add')}</button>}
        </div>
        {open === 'extras'
          ? <div className="progress-form">
            <label className="step-field"><span className="field-label">{t('extras.note')}</span><textarea value={orderNote} rows={3} maxLength={1000} autoFocus onChange={(event) => setOrderNote(event.target.value)} placeholder={t('extras.notePlaceholder')} /></label>
            <label className="step-field"><span className="field-label">{t('extras.shipOn')}</span><input type="date" value={shipOn} onChange={(event) => setShipOn(event.target.value)} /></label>
            <MoneyField label={t('extras.postCost')} value={postCost} onChange={setPostCost} hint={t('extras.postCostHint')} />
            <div className="progress-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(null)} disabled={saving}>{t('createOrder.cancel')}</button>
              <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={() => void save({ note: orderNote.trim(), shipOn, postCost: postCostValue })}>{saving ? <LoaderCircle size={15} className="animate-spin" /> : <Check size={15} />}{t('extras.save')}</button>
            </div>
          </div>
          : <>
            {flow.shipOn && <p className="address-text"><strong>{t('extras.sendOn', { date: formatShipOn(flow.shipOn, language) })}</strong></p>}
            {flow.note && <p className="address-text">{flow.note}</p>}
            {!flow.note && !flow.shipOn && <p className="stock-hint">{t('extras.empty')}</p>}
          </>}
      </section>

      {stepRank(flow.step) < stepRank('shipped') && <section className="order-cancel">
        {open === 'cancel'
          ? <div className="progress-form">
            <h3>{t('cancel.title')}</h3>
            <label className="step-field"><span className="field-label">{t('cancel.reason')}</span><input value={cancelReason} maxLength={300} onChange={(event) => setCancelReason(event.target.value)} placeholder={t('cancel.reasonPlaceholder')} /></label>
            <MoneyField label={t('cancel.refund')} value={refund} onChange={setRefund} hint={t('cancel.refundHint', { paid: formatBaht(money.paid, language) })} />
            {Number(refund) > 0 && <div className="step-field"><span className="field-label">{t('pay.channel')}</span><ChannelPicker value={refundChannel} onChange={setRefundChannel} /></div>}
            {order.lines.some((line) => line.fulfillment === 'ready' && line.productId) && <p className="stock-hint">{t('cancel.readyBack')}</p>}
            {stepRank(flow.step) >= stepRank('purchased') && order.lines.some((line) => line.fulfillment !== 'ready' && line.productId) && <label className="check-row"><input type="checkbox" checked={restockPreorder} onChange={(event) => setRestockPreorder(event.target.checked)} />{t('cancel.restockPreorder')}</label>}
            <p className="step-warning"><AlertTriangle size={14} aria-hidden="true" />{t('cancel.final')}</p>
            <div className="progress-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(null)} disabled={saving}>{t('cancel.keep')}</button>
              <button type="button" className="btn btn-error btn-sm" disabled={saving || Number(refund) > Math.max(0, money.paid)} onClick={() => {
                const refundAmount = Math.max(0, Number(refund) || 0)
                void save({
                  payments: refundAmount > 0 ? [...flow.payments, { id: newPaymentId(), amount: -refundAmount, at: Date.now(), note: t('cancel.refundNote'), channel: refundChannel }] : flow.payments,
                  cancelled: { at: Date.now(), reason: cancelReason.trim(), refund: refundAmount, restockPreorder },
                })
              }}>{saving ? <LoaderCircle size={15} className="animate-spin" /> : <Ban size={15} />}{t('cancel.confirm')}</button>
            </div>
          </div>
          : <button type="button" className="btn btn-ghost btn-sm order-cancel-open" onClick={() => setOpen('cancel')}><Ban size={15} />{t('cancel.open')}</button>}
      </section>}

      {dock && nextAction && open === null && createPortal(
        <div className="order-dock">
          <span><small>{t('steps.next')}</small><strong>{nextAction.title ?? t(`steps.${current!}`)}</strong></span>
          {nextAction.change && <button type="button" className="btn btn-ghost order-dock-change" disabled={saving} onClick={nextAction.change}>{t('createOrder.changeAccount')}</button>}
          <button type="button" className="btn btn-primary" disabled={saving} onClick={nextAction.run}>{nextAction.icon}{nextAction.label}</button>
        </div>,
        dock,
      )}
    </>
  )
}
