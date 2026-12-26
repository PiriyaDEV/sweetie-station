import type { FlowStep, OrderFlow, PaymentChannel, SheetOrder } from './sheet'

/** Steps shown on an order. paid and balance are worked out from payments; the rest are stored as flow.step. */
export type StepKey = 'ordered' | 'paid' | 'purchased' | 'arrived' | 'shipMethod' | 'balance' | 'packed' | 'shipped' | 'closed'

export const STORED_STEPS: FlowStep[] = ['ordered', 'purchased', 'arrived', 'shipMethod', 'packed', 'shipped', 'closed']
export const DEFAULT_EMS_FEE = 30
export const PAYMENT_CHANNELS: PaymentChannel[] = ['bbl', 'scb', 'kbank', 'kshop', 'myshop', 'wallet', 'card', 'cash', 'other']

export function stepRank(step: FlowStep) {
  return Math.max(0, STORED_STEPS.indexOf(step))
}

function legacyStep(status: string): FlowStep {
  if (status === 'สั่งแล้ว' || status === 'รอเข้าไทย') return 'purchased'
  if (status === 'ถึงไทยแล้ว') return 'arrived'
  if (status === 'แพ็คแล้ว') return 'packed'
  if (status === 'ส่งแล้ว') return 'shipped'
  if (status === 'ปิดออเดอร์') return 'closed'
  return 'ordered'
}

export function hasPreorder(order: Pick<SheetOrder, 'lines'>) {
  return order.lines.some((line) => line.fulfillment !== 'ready')
}

/** The order's flow, filled in from the older status fields for orders made before it existed. */
export function flowOf(order: SheetOrder): OrderFlow {
  const saved = order.flow ?? {}
  if (saved.v === 2 && saved.step) {
    return {
      v: 2, step: saved.step, depositRequired: saved.depositRequired ?? 0, payments: saved.payments ?? [],
      shipMethod: saved.shipMethod ?? 'registered', shipFee: saved.shipFee ?? 0, giftWrap: Boolean(saved.giftWrap), giftWrapped: Boolean(saved.giftWrapped),
      chinaShip: saved.chinaShip ?? null, intlShip: saved.intlShip ?? null, postCost: saved.postCost ?? null, note: saved.note ?? '', shipOn: saved.shipOn ?? '', address: saved.address ?? null, cancelled: saved.cancelled ?? null,
      restockedLotIds: saved.restockedLotIds, legacyStock: saved.legacyStock,
    }
  }
  const due = order.totalSales
  const paidAmount = order.paymentStatus === 'จ่ายเต็ม' ? Math.max(order.bankTotal, due) : order.bankTotal
  return {
    v: 2,
    step: legacyStep(order.shippingStatus),
    depositRequired: 0,
    payments: paidAmount > 0 ? [{ id: 'legacy', amount: paidAmount, at: 0, note: '' }] : [],
    shipMethod: 'registered',
    shipFee: 0,
    giftWrap: false,
    chinaShip: null,
    intlShip: null,
    postCost: null,
    note: '',
    shipOn: '',
    address: null,
    cancelled: null,
    ...(saved.legacyStock ? { legacyStock: true } : {}),
  }
}

export type OrderMoney = { gross: number; discount: number; net: number; shipFee: number; due: number; paid: number; outstanding: number }

export function orderMoney(order: SheetOrder, flow = flowOf(order)): OrderMoney {
  const gross = order.grossSales ?? order.lines.reduce((sum, line) => sum + line.salePrice, 0)
  const discount = Math.min(gross, Math.max(0, order.campaignDiscount ?? 0))
  const net = gross - discount
  const shipFee = flow.shipMethod === 'grab' ? 0 : flow.shipFee
  const paid = flow.payments.reduce((sum, payment) => sum + payment.amount, 0)
  return { gross, discount, net, shipFee, due: net + shipFee, paid, outstanding: Math.max(0, net + shipFee - paid) }
}

/** Shipping the shop pays for on an order: inside China, to Thailand, and to the customer. */
export function shippingCosts(order: SheetOrder, flow = flowOf(order)) {
  return (flow.chinaShip ?? 0) + (flow.intlShip ?? 0) + (flow.postCost ?? 0)
}

/** Money received (less refunds) per account over some orders; '' holds payments with no account chosen. */
export function receivedByChannel(orders: SheetOrder[]) {
  const totals = new Map<PaymentChannel | '', number>()
  for (const order of orders) {
    for (const payment of flowOf(order).payments) {
      const channel = payment.channel ?? ''
      totals.set(channel, (totals.get(channel) ?? 0) + payment.amount)
    }
  }
  return totals
}

/** Rough profit of an order whose preorder items have no real cost yet, from the products' rough costs. */
export function estimatedProfit(order: SheetOrder) {
  if (order.profitAmount !== null) return null
  let total = 0
  for (const line of order.lines) {
    if (line.profitAmount !== null) total += line.profitAmount
    else if (line.estCost !== null && line.estCost !== undefined) total += line.salePrice - line.estCost
    else return null
  }
  return total - (order.campaignDiscount ?? 0) - shippingCosts(order)
}

export function stepsFor(order: SheetOrder, flow = flowOf(order)): StepKey[] {
  const money = orderMoney(order, flow)
  const showBalance = flow.depositRequired > 0 || (money.paid > 0 && money.outstanding > 0)
  const steps: StepKey[] = hasPreorder(order) ? ['ordered', 'paid', 'purchased', 'arrived', 'shipMethod'] : ['ordered', 'paid', 'shipMethod']
  if (showBalance) steps.push('balance')
  steps.push('packed', 'shipped', 'closed')
  return steps
}

export function stepDone(order: SheetOrder, key: StepKey, flow = flowOf(order)) {
  if (key === 'ordered') return true
  const money = orderMoney(order, flow)
  if (key === 'paid') return money.paid > 0 || (money.due === 0 && order.lines.length > 0)
  if (key === 'balance') return stepRank(flow.step) >= stepRank('shipMethod') && money.outstanding <= 0
  return stepRank(flow.step) >= stepRank(key)
}

/** The first step not done yet, or null when the order is closed or cancelled. */
export function currentStep(order: SheetOrder, flow = flowOf(order)): StepKey | null {
  if (flow.cancelled) return null
  return stepsFor(order, flow).find((key) => !stepDone(order, key, flow)) ?? null
}

/**
 * Finished steps that fold away. The latest one stays in view, and so does the stored step, which can still be undone.
 * Payments are not stored steps, so right after one the stored step is an earlier one.
 */
export function foldedSteps(order: SheetOrder, flow = flowOf(order)): StepKey[] {
  const current = currentStep(order, flow)
  const done = stepsFor(order, flow).filter((key) => key !== current && stepDone(order, key, flow))
  return done.filter((key, index) => index !== done.length - 1 && (key !== flow.step || key === 'ordered'))
}

/** What still stops a step from being done; empty when it can be done. */
export type StepBlocker = 'address' | 'payment' | 'previous' | 'balance'

export function stepBlockers(order: SheetOrder, key: StepKey, flow = flowOf(order)): StepBlocker[] {
  const blockers: StepBlocker[] = []
  const steps = stepsFor(order, flow)
  const index = steps.indexOf(key)
  if (steps.slice(0, index).some((previous) => previous !== 'paid' && previous !== 'balance' && !stepDone(order, previous, flow))) blockers.push('previous')
  if (key === 'purchased') {
    if (!flow.address?.text) blockers.push('address')
    if (orderMoney(order, flow).paid <= 0) blockers.push('payment')
  }
  if (key === 'packed') {
    if (!flow.address?.text && flow.shipMethod !== 'grab') blockers.push('address')
    if (orderMoney(order, flow).outstanding > 0) blockers.push('balance')
    // Gift wrap is ticked inside the packing checklist itself, so it does not block opening it.
  }
  if (key === 'shipped' && orderMoney(order, flow).outstanding > 0) blockers.push('balance')
  return blockers
}

/** The stored step to go back to when undoing `key`. */
export function stepBefore(key: FlowStep): FlowStep {
  return STORED_STEPS[Math.max(0, stepRank(key) - 1)]
}

/** Pulls a name, a Thai phone number and the rest of a pasted message apart, for the admin to check. */
export function parseAddress(message: string) {
  const textValue = message.replace(/\r/g, '').trim()
  const phoneMatch = textValue.match(/(?:\+66|0)[\s-]?\d(?:[\s-]?\d){7,8}/)
  const phone = phoneMatch ? phoneMatch[0].replace(/[\s-]/g, '').replace(/^\+66/, '0') : ''
  const withoutPhone = (phoneMatch ? textValue.replace(phoneMatch[0], ' ') : textValue)
    .replace(/(?:เบอร์(?:โทร)?|โทร|tel\.?|phone)\s*[:：]?\s*/gi, ' ')
  const lines = withoutPhone.split('\n').map((line) => line.replace(/^\s*(?:ชื่อ|name)\s*[:：]?\s*/i, '').replace(/\s+/g, ' ').trim()).filter(Boolean)
  let name = ''
  let rest = lines
  if (lines.length > 1 && !/\d/.test(lines[0]) && lines[0].length <= 60) {
    name = lines[0]
    rest = lines.slice(1)
  } else if (lines.length === 1) {
    const firstDigit = lines[0].search(/\d/)
    if (firstDigit > 0 && firstDigit <= 60) {
      name = lines[0].slice(0, firstDigit).trim()
      rest = [lines[0].slice(firstDigit).trim()]
    }
  }
  return { name, phone, text: rest.join('\n') }
}

/** True for a message that holds a Thai phone number and a postcode, so it is most likely a delivery address. */
export function looksLikeAddress(message: string) {
  const { phone, text } = parseAddress(message)
  return Boolean(phone) && text.length >= 15 && /(?<!\d)[1-9]\d{4}(?!\d)/.test(text)
}

/** The newest customer message that reads as a full address, as an address; null when there is none. */
export function latestAddress(messages: { sender: string; type: string; text: string; unsent?: boolean }[]) {
  const message = messages.findLast((item) => item.sender === 'customer' && item.type === 'text' && !item.unsent && looksLikeAddress(item.text))
  return message ? parseAddress(message.text) : null
}

/** One piece and no gift wrap: there is nothing to tick off, so packing takes a single tap. */
export function packsInOneTap(order: SheetOrder, flow = flowOf(order)) {
  return order.lines.length === 1 && order.lines[0].quantity === 1 && !flow.giftWrap
}

export function newPaymentId() {
  return `pay-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}
