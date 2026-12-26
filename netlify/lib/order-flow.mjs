// Order flow rules shared by the database layer and its in-memory test double. No database access here.

/** Steps the admin completes, in order. Payment and the balance check are worked out from the payments, not stored. */
export const FLOW_STEPS = ['ordered', 'purchased', 'arrived', 'shipMethod', 'packed', 'shipped', 'closed']
export const SHIP_METHODS = ['registered', 'ems', 'grab']
export const DEFAULT_EMS_FEE = 30
/** Accounts the shop receives money in. '' means not chosen yet, e.g. a payment added from a slip. */
export const PAYMENT_CHANNELS = ['bbl', 'scb', 'kbank', 'kshop', 'myshop', 'wallet', 'card', 'cash', 'other']

function money(value, { nullable = false } = {}) {
  if (nullable && (value === null || value === undefined || value === '')) return null
  const number = Number(value)
  if (!Number.isFinite(number) || Math.abs(number) > 10_000_000) return undefined
  return Math.round(number * 100) / 100
}

function text(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

/** A real calendar day as YYYY-MM-DD, or '' for anything else. */
function day(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return ''
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : ''
}

/** Returns a clean flow, or a string describing what is wrong. */
export function sanitizeFlow(input) {
  if (input === null || input === undefined) return null
  if (typeof input !== 'object' || Array.isArray(input)) return 'Invalid order flow.'
  const step = FLOW_STEPS.includes(input.step) ? input.step : 'ordered'
  const shipMethod = SHIP_METHODS.includes(input.shipMethod) ? input.shipMethod : 'registered'
  const depositRequired = money(input.depositRequired ?? 0)
  const shipFee = money(input.shipFee ?? (shipMethod === 'ems' ? DEFAULT_EMS_FEE : 0))
  const chinaShip = money(input.chinaShip, { nullable: true })
  const intlShip = money(input.intlShip, { nullable: true })
  const postCost = money(input.postCost, { nullable: true })
  if ([depositRequired, shipFee, chinaShip, intlShip, postCost].some((value) => value === undefined || (value !== null && value < 0))) return 'Amounts must be zero or more.'
  if (!Array.isArray(input.payments ?? []) || (input.payments ?? []).length > 50) return 'Invalid payments.'
  const payments = []
  for (const payment of input.payments ?? []) {
    const amount = money(payment?.amount)
    if (!payment || typeof payment !== 'object' || amount === undefined || amount === 0) return 'Each payment needs an amount.'
    payments.push({
      id: /^[\w-]{1,60}$/.test(String(payment.id ?? '')) ? String(payment.id) : `pay-${payments.length + 1}`,
      amount,
      at: Number.isFinite(Number(payment.at)) ? Number(payment.at) : Date.now(),
      note: text(payment.note, 200),
      channel: PAYMENT_CHANNELS.includes(payment.channel) ? payment.channel : '',
    })
  }
  const address = input.address && typeof input.address === 'object'
    ? { name: text(input.address.name, 120), phone: text(input.address.phone, 40), text: text(input.address.text, 600) }
    : null
  let cancelled = null
  if (input.cancelled && typeof input.cancelled === 'object') {
    const refund = money(input.cancelled.refund ?? 0)
    if (refund === undefined || refund < 0) return 'Invalid refund.'
    cancelled = { at: Number(input.cancelled.at) || Date.now(), reason: text(input.cancelled.reason, 300), refund, restockPreorder: Boolean(input.cancelled.restockPreorder) }
  }
  const flow = {
    v: 2,
    step,
    depositRequired,
    payments,
    shipMethod,
    shipFee: shipMethod === 'grab' ? 0 : shipFee,
    giftWrap: Boolean(input.giftWrap),
    giftWrapped: Boolean(input.giftWrapped),
    chinaShip,
    intlShip,
    postCost,
    note: text(input.note, 1000),
    shipOn: day(input.shipOn),
    address: address && (address.name || address.phone || address.text) ? address : null,
    cancelled,
  }
  if (input.legacyStock) flow.legacyStock = true
  if (Array.isArray(input.restockedLotIds)) flow.restockedLotIds = input.restockedLotIds.filter((id) => typeof id === 'string').slice(0, 50)
  return flow
}

/**
 * Keeps payments that reached the stored order after the admin's page loaded it, e.g. from a bank slip.
 * `knownPaymentIds` are the payments that page had; without it the given flow is used as it is.
 */
export function keepUnseenPayments(storedFlow, flow, knownPaymentIds) {
  if (!flow || !Array.isArray(knownPaymentIds)) return flow
  const seen = new Set([...knownPaymentIds, ...flow.payments.map((payment) => payment.id)])
  const unseen = (storedFlow?.payments ?? []).filter((payment) => !seen.has(payment.id))
  return unseen.length ? { ...flow, payments: [...flow.payments, ...unseen] } : flow
}

export function stepRank(step) {
  return Math.max(0, FLOW_STEPS.indexOf(step))
}

/** Takes `qty` units from lots, oldest first. Lots are { id, qtyLeft, unitCost } in FIFO order. */
export function allocateFifo(lots, qty) {
  const takes = []
  let remaining = Math.max(0, Math.round(qty))
  for (const lot of lots) {
    if (remaining <= 0) break
    const take = Math.min(remaining, Math.max(0, lot.qtyLeft))
    if (take <= 0) continue
    takes.push({ lotId: lot.id, qty: take, unitCost: Number(lot.unitCost) || 0 })
    remaining -= take
  }
  return { takes, short: remaining }
}

/** Lines whose stock comes from lots: ready to ship and picked from a product. */
export function usesLots(line, flow) {
  return Boolean(flow && !flow.legacyStock && !flow.cancelled && line.fulfillment === 'ready' && typeof line.productId === 'string' && line.productId)
}

function shippingStatusFor(flow, hasPreorder) {
  if (flow.cancelled) return 'ยกเลิก'
  switch (flow.step) {
    case 'closed': return 'ปิดออเดอร์'
    case 'shipped': return 'ส่งแล้ว'
    case 'packed': return 'แพ็คแล้ว'
    case 'shipMethod':
    case 'arrived': return hasPreorder ? 'ถึงไทยแล้ว' : 'รอส่ง'
    case 'purchased': return 'สั่งแล้ว'
    default: return hasPreorder ? 'ยังไม่ได้สั่ง' : 'รอส่ง'
  }
}

/**
 * Works out every money figure of an order from its lines and flow.
 * `lotCosts` maps a line index to the THB cost of the units it took from lots.
 */
export function settleOrder(order, flow, lotCosts = new Map()) {
  const rate = Number(order.exchangeRate) > 0 ? Number(order.exchangeRate) : null
  const lines = order.lines.map((line, index) => {
    const quantity = Number(line.quantity) || 1
    const salePrice = Number(line.salePrice) || 0
    let costTHB = null
    if (lotCosts.has(index)) costTHB = lotCosts.get(index)
    else if (line.costRMB !== null && line.costRMB !== undefined && line.costRMB !== '' && rate) costTHB = Number(line.costRMB) * rate * quantity
    else if (line.costTHB !== null && line.costTHB !== undefined && !(line.fulfillment === 'ready' && line.productId)) costTHB = Number(line.costTHB)
    costTHB = costTHB === null || !Number.isFinite(costTHB) ? null : Math.round(costTHB * 100) / 100
    // Orders imported from the sheet may carry a profit without a cost; keep it until a cost is entered.
    const givenProfit = line.profitAmount === null || line.profitAmount === undefined || line.profitAmount === '' ? null : Number(line.profitAmount)
    const profitAmount = costTHB !== null ? salePrice - costTHB : Number.isFinite(givenProfit) ? givenProfit : null
    return { ...line, quantity, salePrice, costTHB, profitAmount, profitPercent: profitAmount !== null && salePrice > 0 ? (profitAmount / salePrice) * 100 : null }
  })
  const hasPreorder = lines.some((line) => line.fulfillment !== 'ready')
  const grossSales = lines.reduce((sum, line) => sum + line.salePrice, 0)
  const discount = Math.min(grossSales, Math.max(0, Number(order.campaignDiscount) || 0))
  const netSales = grossSales - discount
  const shipFee = flow.shipMethod === 'grab' ? 0 : flow.shipFee
  const paid = flow.payments.reduce((sum, payment) => sum + payment.amount, 0)
  const shipCosts = (flow.chinaShip ?? 0) + (flow.intlShip ?? 0)
  // What the shop itself pays to send the parcel; separate from shipFee, which the customer pays.
  const postCost = flow.postCost ?? 0
  let totalSales = netSales
  let reportedDiscount = discount
  let reportedLines = lines
  let profitAmount
  let depositTotal = Math.max(0, netSales + shipFee - paid)
  let paymentStatus = paid <= 0 ? 'ยังไม่ได้ชำระ' : paid < netSales + shipFee ? 'มัดจำ' : 'จ่ายเต็ม'
  if (flow.cancelled) {
    // A cancelled order keeps only the money not refunded; goods bought for it are a loss unless put back into stock.
    totalSales = Math.max(0, paid)
    const purchased = stepRank(flow.step) >= stepRank('purchased')
    const preorderCost = purchased && !flow.cancelled.restockPreorder
      ? lines.filter((line) => line.fulfillment !== 'ready').reduce((sum, line) => sum + (line.costTHB ?? 0), 0)
      : 0
    profitAmount = totalSales - preorderCost - (purchased ? shipCosts : 0) - postCost
    depositTotal = 0
    paymentStatus = ''
    // Monthly totals add up line profits, so a cancelled order puts its whole result on its first line and drops the discount.
    reportedDiscount = 0
    reportedLines = lines.map((line, index) => {
      const lineProfit = index === 0 ? profitAmount : 0
      return { ...line, profitAmount: lineProfit, profitPercent: lineProfit !== 0 && line.salePrice > 0 ? (lineProfit / line.salePrice) * 100 : null }
    })
  } else {
    profitAmount = lines.length > 0 && lines.every((line) => line.profitAmount !== null)
      ? lines.reduce((sum, line) => sum + line.profitAmount, 0) - discount - shipCosts - postCost
      : null
  }
  return {
    ...order,
    lines: reportedLines,
    grossSales,
    isCampaign: reportedDiscount > 0,
    campaignDiscount: reportedDiscount,
    totalSales,
    bankTotal: paid,
    depositTotal,
    paymentStatus,
    shippingStatus: shippingStatusFor(flow, hasPreorder),
    trackingNo: String(order.trackingNo ?? '').trim().slice(0, 120),
    profitAmount,
    profitPercent: profitAmount !== null && totalSales > 0 ? (profitAmount / totalSales) * 100 : null,
    quantity: lines.reduce((sum, line) => sum + line.quantity, 0),
    flow,
  }
}
