import { flowOf, orderMoney } from './orderFlow.ts'
import type { SheetOrder } from './sheet'

// Messages sent to customers over LINE. They are always in Thai, whatever language the app is in.

function baht(value: number) {
  return new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 }).format(value)
}

const THAI_POST_BARCODE = /^[A-Z]{2}\d{9}[A-Z]{2}$/

export function thaiPostUrl(trackingNo: string) {
  const code = trackingNo.trim().toUpperCase()
  return THAI_POST_BARCODE.test(code) ? `https://track.thailandpost.co.th/?trackNumber=${code}` : ''
}

/**
 * Cleans a typed or pasted tracking number. Thai Post numbers lose their spaces and become upper case.
 * An order sent in several parcels can hold several numbers, separated by commas or spaces.
 */
export function cleanTrackingNo(value: string) {
  const joined = value.replace(/\s+/g, '').toUpperCase()
  if (THAI_POST_BARCODE.test(joined)) return joined
  return value.split(/[\s,;]+/).filter(Boolean).map((part) => THAI_POST_BARCODE.test(part.toUpperCase()) ? part.toUpperCase() : part).join(', ')
}

/** 'invalid' cannot be a tracking number; 'notThaiPost' may be another courier's, so it is only worth a second look. */
export function trackingProblem(value: string): 'invalid' | 'notThaiPost' | null {
  const numbers = cleanTrackingNo(value).split(', ').filter(Boolean)
  if (numbers.length === 0 || numbers.some((number) => !/^[A-Za-z0-9-]{8,40}$/.test(number) || (number.match(/\d/g) ?? []).length < 6)) return 'invalid'
  return numbers.every((number) => THAI_POST_BARCODE.test(number)) ? null : 'notThaiPost'
}

function itemNames(order: SheetOrder) {
  return order.lines.map((line) => line.itemName).filter(Boolean).join(', ')
}

/** Tells the customer their parcel is on its way; '' when the order has no tracking number. */
export function buildTrackingMessage(order: SheetOrder) {
  const trackingNo = order.trackingNo?.trim()
  if (!trackingNo) return ''
  const url = thaiPostUrl(trackingNo)
  return [
    'จัดส่งสินค้าแล้วนะคะ 📦',
    ...(itemNames(order) ? [itemNames(order)] : []),
    `เลขพัสดุ ${trackingNo}`,
    ...(url ? [`เช็กสถานะได้ที่ ${url}`] : []),
    'ขอบคุณที่สั่งซื้อนะคะ 💕',
  ].join('\n')
}

/** Asks for what is still owed: the deposit when nothing is paid yet, otherwise the rest. '' when nothing is owed. */
export function buildPaymentMessage(orders: SheetOrder[]) {
  const owing = orders.map((order) => {
    const flow = flowOf(order)
    const money = orderMoney(order, flow)
    const deposit = money.paid <= 0 && flow.depositRequired > 0 && flow.depositRequired < money.outstanding
    return { order, amount: flow.cancelled ? 0 : deposit ? flow.depositRequired : money.outstanding, deposit }
  }).filter(({ amount }) => amount > 0)
  if (owing.length === 0) return ''
  const label = (deposit: boolean) => deposit ? 'ยอดมัดจำ' : 'ยอดค้างจ่าย'
  if (owing.length === 1) {
    const [{ order, amount, deposit }] = owing
    return `${label(deposit)}${itemNames(order) ? ` ${itemNames(order)}` : ''} ${baht(amount)} บาทค่ะ\nโอนแล้วรบกวนส่งสลิปในแชทนี้ได้เลยนะคะ 🙏`
  }
  return [
    'แจ้งยอดที่ต้องชำระค่ะ',
    ...owing.map(({ order, amount, deposit }) => `• ${itemNames(order) || 'ออเดอร์'} — ${label(deposit)} ${baht(amount)} บาท`),
    `รวม ${baht(owing.reduce((sum, { amount }) => sum + amount, 0))} บาท`,
    'โอนแล้วรบกวนส่งสลิปในแชทนี้ได้เลยนะคะ 🙏',
  ].join('\n')
}
