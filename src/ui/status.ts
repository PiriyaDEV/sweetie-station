// Status labels and style keys shared by badges, filters and selects.
type Translate = (key: string) => string

export const PAYMENT_STATUSES = ['ยังไม่ได้ชำระ', 'มัดจำ', 'จ่ายเต็ม'] as const
// Preorder: ยังไม่ได้สั่ง → สั่งแล้ว → ถึงไทยแล้ว → ส่งแล้ว. Ready to ship: รอส่ง → ส่งแล้ว. รอเข้าไทย is kept for older orders.
export const SHIPPING_STATUSES = ['ยังไม่ได้สั่ง', 'สั่งแล้ว', 'รอเข้าไทย', 'ถึงไทยแล้ว', 'รอส่ง', 'แพ็คแล้ว', 'ส่งแล้ว', 'ปิดออเดอร์', 'ยกเลิก'] as const

export function paymentStatusLabel(status: string, t: Translate) {
  if (status === 'ยังไม่ได้ชำระ') return t('detail.paymentUnpaid')
  if (status === 'จ่ายเต็ม') return t('detail.paymentFull')
  if (status === 'มัดจำ') return t('detail.paymentDeposit')
  return status || t('detail.notSet')
}

export function shippingStatusLabel(status: string, t: Translate) {
  if (status === 'ยังไม่ได้สั่ง') return t('detail.shippingNotOrdered')
  if (status === 'สั่งแล้ว') return t('detail.shippingOrdered')
  if (status === 'รอเข้าไทย') return t('detail.shippingInbound')
  if (status === 'ถึงไทยแล้ว') return t('detail.shippingArrived')
  if (status === 'รอส่ง') return t('detail.shippingReady')
  if (status === 'ส่งแล้ว') return t('detail.shippingSent')
  if (status === 'แพ็คแล้ว') return t('detail.shippingPacked')
  if (status === 'ปิดออเดอร์') return t('detail.shippingClosed')
  if (status === 'ยกเลิก') return t('detail.shippingCancelled')
  return status || t('detail.notSet')
}

export function paymentBadgeClass(status: string) {
  if (status === 'ยังไม่ได้ชำระ') return 'unpaid'
  if (status === 'จ่ายเต็ม') return 'paid'
  if (status === 'มัดจำ') return 'deposit'
  return 'neutral'
}

export function shippingBadgeClass(status: string) {
  if (status === 'ยังไม่ได้สั่ง') return 'not-ordered'
  if (status === 'สั่งแล้ว') return 'ordered'
  if (status === 'ส่งแล้ว') return 'shipped'
  if (status === 'รอเข้าไทย') return 'inbound'
  if (status === 'ถึงไทยแล้ว') return 'arrived'
  if (status === 'รอส่ง') return 'ready'
  if (status === 'แพ็คแล้ว') return 'packed'
  if (status === 'ปิดออเดอร์') return 'closed'
  if (status === 'ยกเลิก') return 'cancelled'
  return 'neutral'
}

// The shorter set shown above order lists; each one covers one or more statuses.
export const ORDER_FILTERS = ['all', 'owing', 'to-buy', 'incoming', 'to-ship', 'sent', 'cancelled'] as const

/** Not paid in full yet, and not cancelled. */
export function isOwing(order: { paymentStatus: string; shippingStatus: string }) {
  return (order.paymentStatus === 'ยังไม่ได้ชำระ' || order.paymentStatus === 'มัดจำ') && order.shippingStatus !== 'ยกเลิก'
}

export function statusFilterLabel(filter: string, t: Translate) {
  const keys: Record<string, string> = {
    all: 'filters.allStatuses',
    owing: 'filters.owing',
    'to-buy': 'filters.toBuy',
    incoming: 'filters.incoming',
    'to-ship': 'filters.toShip',
    sent: 'filters.sent',
    paid: 'detail.paymentFull',
    unpaid: 'detail.paymentUnpaid',
    deposit: 'detail.paymentDeposit',
    shipped: 'detail.shippingSent',
    'not-ordered': 'detail.shippingNotOrdered',
    ordered: 'detail.shippingOrdered',
    inbound: 'detail.shippingInbound',
    arrived: 'detail.shippingArrived',
    ready: 'detail.shippingReady',
    packed: 'detail.shippingPacked',
    closed: 'detail.shippingClosed',
    cancelled: 'detail.shippingCancelled',
    unlisted: 'filters.unlisted',
  }
  return t(keys[filter] ?? filter)
}

export function orderMatchesStatus(order: { paymentStatus: string; shippingStatus: string }, filter: string) {
  if (filter === 'owing') return isOwing(order)
  if (filter === 'to-buy') return order.shippingStatus === 'ยังไม่ได้สั่ง'
  if (filter === 'incoming') return order.shippingStatus === 'สั่งแล้ว' || order.shippingStatus === 'รอเข้าไทย'
  if (filter === 'to-ship') return order.shippingStatus === 'ถึงไทยแล้ว' || order.shippingStatus === 'รอส่ง' || order.shippingStatus === 'แพ็คแล้ว'
  if (filter === 'sent') return order.shippingStatus === 'ส่งแล้ว' || order.shippingStatus === 'ปิดออเดอร์'
  if (filter === 'paid') return order.paymentStatus === 'จ่ายเต็ม'
  if (filter === 'unpaid') return order.paymentStatus === 'ยังไม่ได้ชำระ'
  if (filter === 'deposit') return order.paymentStatus === 'มัดจำ'
  if (filter === 'shipped') return order.shippingStatus === 'ส่งแล้ว'
  if (filter === 'not-ordered') return order.shippingStatus === 'ยังไม่ได้สั่ง'
  if (filter === 'ordered') return order.shippingStatus === 'สั่งแล้ว'
  if (filter === 'inbound') return order.shippingStatus === 'รอเข้าไทย'
  if (filter === 'arrived') return order.shippingStatus === 'ถึงไทยแล้ว'
  if (filter === 'ready') return order.shippingStatus === 'รอส่ง'
  if (filter === 'packed') return order.shippingStatus === 'แพ็คแล้ว'
  if (filter === 'closed') return order.shippingStatus === 'ปิดออเดอร์'
  if (filter === 'cancelled') return order.shippingStatus === 'ยกเลิก'
  if (filter === 'unlisted') return !order.paymentStatus && !order.shippingStatus
  return true
}
