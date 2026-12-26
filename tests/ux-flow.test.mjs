import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanTrackingNo, trackingProblem } from '../src/customerMessages.ts'
import { currentStep, foldedSteps, latestAddress, looksLikeAddress, packsInOneTap } from '../src/orderFlow.ts'

function order({ flow = {}, fulfillment = 'preorder' } = {}) {
  return {
    id: 'o1', sheetRow: 1, day: '2026-12-23', lineName: 'Ploy', customerName: 'Ploy', paymentStatus: '', shippingStatus: '',
    lines: [{ row: 1, itemName: 'กระเป๋า', quantity: 1, salePrice: 890, fulfillment, images: [], attributes: [], profitAmount: null }],
    totalSales: 890, grossSales: 890, campaignDiscount: 0, bankTotal: 0, depositTotal: 0, quantity: 1,
    flow: { v: 2, step: 'ordered', depositRequired: 0, payments: [], shipMethod: 'registered', shipFee: 0, address: null, ...flow },
  }
}
const paid = (amount) => [{ id: 'p', amount, at: 1 }]

test('tracking numbers are cleaned, and text that is no tracking number is refused', () => {
  assert.equal(cleanTrackingNo(' eb 1234 5678 9 th '), 'EB123456789TH')
  assert.equal(cleanTrackingNo('eb123456789th, EB987654321TH'), 'EB123456789TH, EB987654321TH')
  assert.equal(trackingProblem('EB123456789TH'), null)
  assert.equal(trackingProblem('EB123456789TH EB987654321TH'), null)
  for (const value of ['', 'abc', 'EB12345', 'ส่งแล้วค่ะ', 'sentyesterday', 'EB123456789TH abc']) assert.equal(trackingProblem(value), 'invalid', value)
})

test('other couriers and mistyped Thailand Post numbers get a second look, not a refusal', () => {
  for (const value of ['820123456789', 'TH01234567890A', 'KEX-1234567890', 'EB12345678TH']) assert.equal(trackingProblem(value), 'notThaiPost', value)
})

test('the payment stays in view right after it is recorded', () => {
  const justPaid = order({ flow: { payments: paid(890) } })
  assert.equal(currentStep(justPaid), 'purchased')
  assert.deepEqual(foldedSteps(justPaid), ['ordered'])
  assert.deepEqual(foldedSteps(order()), [])
})

test('the step that can be undone never folds away', () => {
  const balancePaid = order({ flow: { step: 'shipMethod', depositRequired: 300, payments: [...paid(300), { id: 'q', amount: 590, at: 2 }] } })
  assert.equal(currentStep(balancePaid), 'packed')
  assert.deepEqual(foldedSteps(balancePaid), ['ordered', 'paid', 'purchased', 'arrived'])
  assert.deepEqual(foldedSteps(order({ fulfillment: 'ready', flow: { step: 'packed', payments: paid(890) } })), ['ordered', 'paid', 'shipMethod'])
})

test('a message with a phone number and a postcode is taken for an address', () => {
  assert.equal(looksLikeAddress('พลอย ใจดี\n99/1 ถ.สุขุมวิท แขวงคลองเตย กรุงเทพ 10110\nโทร 081-234-5678'), true)
  for (const text of ['โทรกลับ 081-234-5678 นะคะ', 'ราคา 10110 บาทใช่ไหมคะ', 'สวัสดีค่ะ']) assert.equal(looksLikeAddress(text), false, text)
})

test('a new order from a chat takes the newest address the customer typed', () => {
  const say = (text, sender = 'customer', extra = {}) => ({ sender, type: 'text', text, ...extra })
  const older = say('พลอย ใจดี\n99/1 ถ.สุขุมวิท แขวงคลองเตย กรุงเทพ 10110\nโทร 081-234-5678')
  const newer = say('พลอย ใจดี\n12/3 ถ.ลาดพร้าว แขวงจอมพล กรุงเทพ 10900\nโทร 081-234-5678')
  assert.match(latestAddress([older, newer, say('ขอบคุณค่ะ')]).text, /ลาดพร้าว/)
  assert.match(latestAddress([older, { ...newer, unsent: true }, { ...newer, sender: 'admin' }]).text, /สุขุมวิท/)
  assert.equal(latestAddress([say('สวัสดีค่ะ')]), null)
})

test('only a single piece without gift wrap is packed in one tap', () => {
  assert.equal(packsInOneTap(order()), true)
  assert.equal(packsInOneTap(order({ flow: { giftWrap: true } })), false)
  const two = order()
  two.lines[0].quantity = 2
  assert.equal(packsInOneTap(two), false)
})
