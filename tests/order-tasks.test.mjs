import test from 'node:test'
import assert from 'node:assert/strict'
import { orderMatchesQuery, owedOn, tasksOf } from '../src/orderTasks.ts'
import { buildPaymentMessage, buildTrackingMessage } from '../src/customerMessages.ts'

const today = '2026-12-23'
function order({ flow = {}, line = {}, ...rest } = {}) {
  return {
    id: 'o1', sheetRow: 1, day: today, lineName: 'Ploy', customerName: 'Ploy', paymentStatus: '', shippingStatus: '',
    lines: [{ row: 1, itemName: 'กระเป๋า', quantity: 1, salePrice: 890, fulfillment: 'preorder', images: [], attributes: [], profitAmount: null, ...line }],
    totalSales: 890, grossSales: 890, campaignDiscount: 0, bankTotal: 0, depositTotal: 0, quantity: 1,
    flow: { v: 2, step: 'ordered', depositRequired: 0, payments: [], shipMethod: 'registered', shipFee: 0, address: null, ...flow }, ...rest,
  }
}
const paid = (amount) => [{ id: 'p', amount, at: 1 }]

test('each step of an order becomes one kind of work', () => {
  assert.deepEqual(tasksOf(order(), today), ['collect'])
  assert.deepEqual(tasksOf(order({ flow: { payments: paid(300) } }), today), ['buy'])
  assert.deepEqual(tasksOf(order({ flow: { step: 'purchased', payments: paid(890) } }), today), ['arrive'])
  assert.deepEqual(tasksOf(order({ flow: { step: 'shipMethod', payments: paid(300) } }), today), ['collect'])
  assert.deepEqual(tasksOf(order({ flow: { step: 'shipMethod', payments: paid(890) } }), today), ['pack'])
  assert.deepEqual(tasksOf(order({ flow: { step: 'packed', payments: paid(890) } }), today), ['ship'])
  assert.deepEqual(tasksOf(order({ flow: { step: 'closed', payments: paid(890) } }), today), [])
})

test('a requested send date shows on and after that day, until the parcel is sent', () => {
  assert.deepEqual(tasksOf(order({ flow: { shipOn: '2026-12-22' } }), today), ['sendToday', 'collect'])
  assert.deepEqual(tasksOf(order({ flow: { shipOn: '2026-12-24' } }), today), ['collect'])
  assert.deepEqual(tasksOf(order({ flow: { shipOn: today, step: 'shipped', payments: paid(890) } }), today), ['close'])
})

test('cancelled orders and old imported orders are not work', () => {
  assert.deepEqual(tasksOf(order({ flow: { cancelled: { at: 1, reason: '', refund: 0 } } }), today), [])
  assert.equal(owedOn(order({ flow: { cancelled: { at: 1, reason: '', refund: 0 } } })), 0)
  assert.deepEqual(tasksOf({ ...order(), flow: undefined }, today), [])
  assert.deepEqual(tasksOf({ ...order({ shippingStatus: 'ส่งแล้ว' }), flow: undefined }, today), [])
})

test('orders are found by tracking number and by phone in any format', () => {
  const found = order({ trackingNo: 'EY123456789TH', flow: { address: { name: 'พลอย', phone: '081-234-5678', text: 'กทม' } } })
  for (const query of ['ey1234', '0812345678', '081 234', 'กระเป๋า', 'พลอย', ' ploy ']) assert.ok(orderMatchesQuery(found, query), query)
  assert.ok(!orderMatchesQuery(found, '0999999999'))
})

test('payment messages ask for the deposit first, then for the rest including shipping', () => {
  assert.match(buildPaymentMessage([order({ flow: { depositRequired: 300 } })]), /ยอดมัดจำ กระเป๋า 300 บาท/)
  assert.match(buildPaymentMessage([order({ flow: { depositRequired: 300, payments: paid(300), shipMethod: 'ems', shipFee: 30 } })]), /ยอดค้างจ่าย กระเป๋า 620 บาท/)
  assert.match(buildPaymentMessage([order(), order({ flow: { payments: paid(400) } })]), /รวม 1,380 บาท/)
  assert.equal(buildPaymentMessage([order({ flow: { payments: paid(890) } })]), '')
})

test('tracking messages link only to Thailand Post numbers', () => {
  assert.equal(buildTrackingMessage(order()), '')
  assert.match(buildTrackingMessage(order({ trackingNo: 'EY123456789TH' })), /trackNumber=EY123456789TH/)
  assert.doesNotMatch(buildTrackingMessage(order({ trackingNo: 'KEX123' })), /http/)
})
