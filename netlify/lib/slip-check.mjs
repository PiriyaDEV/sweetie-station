import { fetchLineContent } from './line.mjs'
import { findSlipQr, matchSlipToOrder, readSlipQr, verifySlipWithSlipOk } from './slip.mjs'
import { claimSlip, listOpenFlowOrdersForCustomer, setLineMessageSlip, upsertOrder } from './database.mjs'
import { sanitizeFlow } from './order-flow.mjs'
import { notifyAdmins } from './push.mjs'

const MAX_IMAGE_BYTES = 12 * 1024 * 1024

function slipOkConfig(env) {
  const branchId = env.SLIPOK_BRANCH_ID || ''
  const apiKey = env.SLIPOK_API_KEY || ''
  return branchId && apiKey ? { branchId, apiKey } : null
}

function orderLabel(order) {
  return `${order.customerName || order.lineName || 'ออเดอร์'}${order.sheetRow ? ` #${Math.max(1, order.sheetRow - 1)}` : ''}`
}

/**
 * Checks a customer's image for a bank slip. When the slip is real, unused and its amount matches one
 * open order's balance (or deposit), the payment is added to that order. The result is stored on the message.
 * Returns the stored result, or null when the image is not a slip. Never throws.
 */
export async function checkSlipMessage(message, { accessToken, env = process.env, fetchImpl = fetch, readImage, readQr = findSlipQr } = {}) {
  if (message?.sender !== 'customer' || message.type !== 'image') return null
  try {
    const bytes = readImage ? await readImage(message) : await downloadImage(message.messageId, accessToken, fetchImpl)
    if (!bytes) return null
    const qr = readQr(bytes)
    if (!qr) return null

    const config = slipOkConfig(env)
    const read = readSlipQr(qr)
    // SlipOK checks bank slips only. Without a check, the reference number still shows a slip that was sent before.
    if (!config || read?.source === 'truemoney') {
      const isNew = !read || await claimSlip({ transRef: `seen:${read.bank}:${read.transRef}`, messageId: message.messageId, lineUserId: message.lineUserId, amount: 0 })
      return save(message, { status: isNew ? 'unchecked' : 'repeated', ...(read ? { bank: read.bank, transRef: read.transRef } : {}) })
    }

    const verified = await verifySlipWithSlipOk(qr, config, fetchImpl)
    const slip = verified.slip
    if (verified.status !== 'valid' || !slip) return save(message, { status: verified.status, ...(slip ?? {}) })

    const orders = await listOpenFlowOrdersForCustomer(message.lineUserId)
    const match = matchSlipToOrder(orders.map((item) => item.order), slip.amount)
    const target = match.order ? orders.find((item) => item.order.id === match.order.id) : null
    if (!(await claimSlip({ transRef: slip.transRef || `msg-${message.messageId}`, messageId: message.messageId, lineUserId: message.lineUserId, amount: slip.amount, orderId: target?.order.id }))) {
      return save(message, { status: 'duplicate', ...slip })
    }
    if (!target) return save(message, { status: 'valid', reason: match.reason, ...slip })

    const order = target.order
    const payment = {
      id: `slip-${String(slip.transRef || message.messageId).replace(/[^\w-]/g, '').slice(0, 50)}`,
      amount: slip.amount,
      at: message.timestamp || Date.now(),
      note: `สลิปโอนเงิน${slip.sender ? ` · ${slip.sender}` : ''}${slip.transRef ? ` · ${slip.transRef}` : ''}`,
    }
    const flow = sanitizeFlow({ ...order.flow, payments: [...(order.flow.payments ?? []), payment] })
    if (typeof flow === 'string') return save(message, { status: 'valid', reason: 'saveFailed', ...slip })
    try {
      await upsertOrder(target.sheetId, { ...order, flow }, true)
    } catch (error) {
      console.error('Slip payment could not be saved.', error instanceof Error ? error.message : error)
      return save(message, { status: 'valid', reason: 'saveFailed', ...slip })
    }
    const result = await save(message, { status: 'paid', kind: match.kind, orderId: order.id, sheetId: target.sheetId, orderLabel: orderLabel(order), ...slip })
    await notifyAdmins({
      type: 'slip-paid',
      title: 'รับยอดโอนแล้ว ✓',
      body: `฿${slip.amount.toLocaleString('th-TH')} · ${orderLabel(order)}`,
      url: `/admin/sheets/${encodeURIComponent(target.sheetId)}/orders/${encodeURIComponent(order.id)}`,
    })
    return result
  } catch (error) {
    console.error('Slip check failed.', error instanceof Error ? error.message : error)
    return null
  }
}

async function downloadImage(messageId, accessToken, fetchImpl) {
  if (!accessToken) return null
  const response = await fetchLineContent(messageId, accessToken, fetchImpl)
  if (!response.ok) return null
  if (!/jpe?g/i.test(response.headers.get('content-type') || 'image/jpeg')) return null
  const buffer = new Uint8Array(await response.arrayBuffer())
  return buffer.byteLength > 0 && buffer.byteLength <= MAX_IMAGE_BYTES ? buffer : null
}

async function save(message, result) {
  const stored = { ...result, checkedAt: Date.now() }
  await setLineMessageSlip(message.messageId, stored)
  return stored
}
