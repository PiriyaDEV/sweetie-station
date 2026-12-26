import jpeg from 'jpeg-js'
import jsQR from 'jsqr'
import { slipVerify } from 'promptparse/validate'
import { parseTrueMoneySlipVerify } from 'thai-qr-payment/payload'

// Thai bank transfer slips carry a "mini QR" for the banks' slip-verification service.
// Its payload is EMV-style TLV; tag 00 holds sub-tag 00 = "000001" (the slip-verify API id).
export function isSlipQr(text) {
  if (typeof text !== 'string' || text.length < 20 || text.length > 400) return false
  if (readSlipQr(text)) return true
  const head = readTlv(text)?.get('00')
  return Boolean(head) && readTlv(head)?.get('00') === '000001'
}

/**
 * What a slip QR says by itself: where the money came from and the transfer's reference number.
 * promptparse reads bank slips and thai-qr-payment reads TrueMoney ones; both check the QR's checksum.
 * This does not prove that the money arrived, and the QR holds no amount. Null when it cannot be read.
 */
export function readSlipQr(text) {
  if (typeof text !== 'string') return null
  const bank = slipVerify(text)
  if (bank?.transRef) return { source: 'bank', bank: String(bank.sendingBank ?? '').slice(0, 10), transRef: String(bank.transRef).slice(0, 80) }
  const wallet = parseTrueMoneySlipVerify(text)
  if (wallet?.transactionId) return { source: 'truemoney', bank: 'truemoney', transRef: String(wallet.transactionId).slice(0, 80) }
  return null
}

function readTlv(text) {
  const fields = new Map()
  let index = 0
  while (index < text.length) {
    const tag = text.slice(index, index + 2)
    const length = Number(text.slice(index + 2, index + 4))
    if (!/^\d{2}$/.test(tag) || !Number.isInteger(length) || index + 4 + length > text.length) return null
    fields.set(tag, text.slice(index + 4, index + 4 + length))
    index += 4 + length
  }
  return fields
}

/** Finds a slip QR in a JPEG image. Returns the QR text, or null when there is none (most chat photos). */
export function findSlipQr(bytes) {
  let image
  try {
    image = jpeg.decode(bytes, { useTArray: true, maxResolutionInMP: 40, maxMemoryUsageInMB: 512 })
  } catch {
    return null
  }
  const data = new Uint8ClampedArray(image.data.buffer, image.data.byteOffset, image.data.byteLength)
  const found = jsQR(data, image.width, image.height, { inversionAttempts: 'dontInvert' })
  return found && isSlipQr(found.data) ? found.data : null
}

const SLIPOK_ERRORS = {
  1004: 'quota',
  1007: 'notSlip',
  1008: 'notSlip',
  1009: 'retry',
  1010: 'retry',
  1011: 'invalid',
  1012: 'duplicate',
  1014: 'wrongReceiver',
}

/**
 * Asks SlipOK whether the transfer behind a slip QR really happened.
 * Returns { status: 'valid' | 'duplicate' | 'invalid' | 'wrongReceiver' | 'notSlip' | 'quota' | 'retry' | 'error', slip? }.
 */
export async function verifySlipWithSlipOk(qr, { branchId, apiKey }, fetchImpl = fetch) {
  let response
  try {
    response = await fetchImpl(`https://api.slipok.com/api/line/apikey/${encodeURIComponent(branchId)}`, {
      method: 'POST',
      headers: { 'x-authorization': apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({ data: qr, log: true }),
    })
  } catch {
    return { status: 'retry' }
  }
  const body = await response.json().catch(() => null)
  const data = body?.data && typeof body.data === 'object' ? body.data : null
  if (response.ok && body?.success && data) return { status: 'valid', slip: slipFrom(data) }
  const status = SLIPOK_ERRORS[Number(body?.code)] ?? (response.status === 401 || response.status === 403 ? 'error' : 'invalid')
  return { status, slip: data && Number(data.amount) > 0 ? slipFrom(data) : undefined, code: Number(body?.code) || response.status }
}

function party(value) {
  if (!value || typeof value !== 'object') return ''
  return String(value.displayName || value.name || '').slice(0, 80)
}

function slipFrom(data) {
  return {
    transRef: String(data.transRef ?? '').slice(0, 80),
    amount: Math.round(Number(data.amount) * 100) / 100 || 0,
    date: [data.transDate, data.transTime].filter(Boolean).join(' ').slice(0, 40),
    sender: party(data.sender),
    receiver: party(data.receiver),
    bank: String(data.sendingBank ?? '').slice(0, 10),
  }
}

const near = (a, b) => Math.abs(a - b) < 0.01

/**
 * Which open order a paid amount belongs to: the full balance, or the deposit still due.
 * `orders` are this customer's orders with a flow. Returns { order, kind } or { reason }.
 */
export function matchSlipToOrder(orders, amount) {
  const open = orders.filter((order) => order.flow && !order.flow.cancelled && order.flow.step !== 'closed')
  if (!open.length) return { reason: 'noOrder' }
  const matches = []
  for (const order of open) {
    const paid = (order.flow.payments ?? []).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
    const balance = Number(order.depositTotal) || 0
    const depositDue = Math.max(0, (Number(order.flow.depositRequired) || 0) - paid)
    if (balance > 0 && near(amount, balance)) matches.push({ order, kind: 'full' })
    else if (depositDue > 0 && near(amount, depositDue)) matches.push({ order, kind: 'deposit' })
  }
  if (matches.length === 1) return matches[0]
  return { reason: matches.length ? 'manyOrders' : 'amountMismatch' }
}
