import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { createMemoryDatabaseAdapter } from './helpers/memory-database.mjs'
import { listOpenFlowOrdersForCustomer, setDatabaseAdapterForTests } from '../netlify/lib/database.mjs'
import { checkSlipMessage } from '../netlify/lib/slip-check.mjs'
import { findSlipQr, isSlipQr, readSlipQr } from '../netlify/lib/slip.mjs'
import { barcodesFromHook, resetThaiPostTokenForTests, subscribeShippedParcels, trackShippedParcels } from '../netlify/lib/thailand-post.mjs'

// The QR holds made-up data in the bank slip format.
const image = new Uint8Array(await readFile(new URL('./fixtures/fake-slip-qr.jpg', import.meta.url)))
const env = { SLIPOK_BRANCH_ID: '1', SLIPOK_API_KEY: 'test-key' }
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const slipOk = (amount, transRef = 'REF1') => async () => reply({ success: true, data: { amount, transRef, sender: { displayName: 'Test Sender' } } })
const flow = (extra = {}) => ({ v: 2, step: 'ordered', payments: [], depositRequired: 0, shipMethod: 'registered', shipFee: 50, giftWrap: false, chinaShip: null, intlShip: null, address: null, ...extra })
const line = (salePrice) => ({ itemName: 'Item', quantity: 1, salePrice, images: [], attributes: [], fulfillment: 'preorder' })

async function setup(orders) {
  const adapter = createMemoryDatabaseAdapter()
  setDatabaseAdapterForTests(adapter)
  for (const { price, ...order } of orders) await adapter.upsertOrder('s1', { lineUserId: 'U1', lineName: 'Test', customerName: '', trackingNo: '', exchangeRate: 5, lines: [line(price)], ...order })
  const send = async (messageId) => {
    const message = { messageId, lineUserId: 'U1', sender: 'customer', type: 'image', timestamp: 1000 }
    await adapter.insertLineMessage(message)
    return message
  }
  return { adapter, send, order: (id) => adapter.state.orders.get(`s1:${id}`) }
}

test('a slip matching one open order is added as its payment, and the same slip cannot pay twice', async () => {
  const { adapter, send, order } = await setup([{ id: 'a', price: 500, flow: flow() }])
  assert.ok(findSlipQr(image))
  const due = order('a').depositTotal
  assert.ok(due > 0)
  const options = { env, readImage: async () => image, fetchImpl: slipOk(due) }

  const first = await checkSlipMessage(await send('m1'), options)
  assert.equal(first.status, 'paid')
  assert.equal(first.orderId, 'a')
  assert.equal(order('a').flow.payments.length, 1)
  assert.equal(order('a').depositTotal, 0)
  assert.equal(adapter.state.messages.get('m1').payload.slip.status, 'paid')

  assert.equal((await checkSlipMessage(await send('m2'), options)).status, 'duplicate')
  assert.equal(order('a').flow.payments.length, 1)
})

test('a slip is not applied when the amount is wrong, two orders match, or no slip service is set', async () => {
  const { send, order } = await setup([{ id: 'a', price: 500, flow: flow() }, { id: 'b', price: 500, flow: flow() }])
  const readImage = async () => image
  assert.equal((await checkSlipMessage(await send('m1'), { env, readImage, fetchImpl: slipOk(1, 'R1') })).reason, 'amountMismatch')
  assert.equal((await checkSlipMessage(await send('m2'), { env, readImage, fetchImpl: slipOk(order('a').depositTotal, 'R2') })).reason, 'manyOrders')
  assert.equal((await checkSlipMessage(await send('m3'), { env: {}, readImage })).status, 'unchecked')
  assert.equal(await checkSlipMessage(await send('m4'), { env, readImage: async () => new Uint8Array([1, 2, 3]) }), null)
  assert.equal(order('a').flow.payments.length + order('b').flow.payments.length, 0)
})

test('open orders for a customer leave out closed and cancelled ones', async () => {
  await setup([{ id: 'a', price: 1, flow: flow() }, { id: 'b', price: 1, flow: flow({ step: 'closed' }) }, { id: 'c', price: 1, flow: flow({ cancelled: { at: 1, reason: '', refund: 0 } }) }])
  assert.deepEqual((await listOpenFlowOrdersForCustomer('U1')).map((item) => [item.sheetId, item.order.id]), [['s1', 'a']])
})

test('a delivered parcel closes a paid order but not one that still owes money', async () => {
  const shipped = { step: 'shipped', shipFee: 0 }
  const { adapter, order } = await setup([
    { id: 'paid', price: 500, trackingNo: 'EX123456789TH', flow: flow({ ...shipped, payments: [{ id: 'p', amount: 500, at: 1, note: '' }] }) },
    { id: 'owes', price: 500, trackingNo: 'EX987654321TH', flow: flow(shipped) },
  ])
  resetThaiPostTokenForTests()
  const fetchImpl = async (url, options) => {
    if (url.endsWith('/token')) return reply({ token: 't', expire: '2099-01-01 00:00:00' })
    const items = Object.fromEntries(JSON.parse(options.body).barcode.map((code) => [code, [{ status: '103' }, { status: '501', status_description: 'Delivered' }]]))
    return reply({ response: { items } })
  }
  assert.deepEqual(await trackShippedParcels({ apiToken: 'x', fetchImpl }), { checked: 2, closed: 1, configured: true })
  assert.equal(order('paid').flow.step, 'closed')
  assert.equal(order('owes').flow.step, 'shipped')
  assert.equal(adapter.state.parcels.get('EX123456789TH').status, '501')
  assert.deepEqual(await trackShippedParcels({ apiToken: '', fetchImpl }), { checked: 0, closed: 0, configured: false })
})

test('a slip QR names its bank or wallet and reference without any paid service', () => {
  const bank = '00410006000001010301402202026122612345678TEST5102TH9104ED53'
  const wallet = '00490002010102010203P2P0314500123456789010408261220269104cb18'
  assert.deepEqual(readSlipQr(bank), { source: 'bank', bank: '014', transRef: '2026122612345678TEST' })
  assert.deepEqual(readSlipQr(wallet), { source: 'truemoney', bank: 'truemoney', transRef: '50012345678901' })
  assert.ok(isSlipQr(bank) && isSlipQr(wallet))
  assert.equal(readSlipQr(bank.replace('TEST', 'FAKE')), null)
  assert.equal(readSlipQr('https://example.com'), null)
})

test('without a slip service, the same slip sent again is pointed out and nothing is paid', async () => {
  const { send, order } = await setup([{ id: 'a', price: 500, flow: flow() }])
  const readQr = () => '00410006000001010301402202026122612345678TEST5102TH9104ED53'
  const options = { env: {}, readImage: async () => image, readQr }
  const first = await checkSlipMessage(await send('m1'), options)
  assert.deepEqual([first.status, first.bank, first.transRef], ['unchecked', '014', '2026122612345678TEST'])
  assert.equal((await checkSlipMessage(await send('m2'), options)).status, 'repeated')
  assert.equal(order('a').flow.payments.length, 0)
  // Once SlipOK is set up, a slip seen earlier can still be checked and paid.
  const paid = await checkSlipMessage(await send('m3'), { ...options, env, fetchImpl: slipOk(order('a').depositTotal, '2026122612345678TEST') })
  assert.equal(paid.status, 'paid')
})

test('a Thailand Post call refreshes only our parcels, from the real API, and each is subscribed once', async () => {
  const shipped = flow({ step: 'shipped', shipFee: 0, payments: [{ id: 'p', amount: 500, at: 1, note: '' }] })
  const { order } = await setup([{ id: 'a', price: 500, trackingNo: 'EX123456789TH', flow: shipped }, { id: 'b', price: 500, trackingNo: 'EX987654321TH', flow: shipped }])
  resetThaiPostTokenForTests()
  const asked = []
  let status = '201'
  const fetchImpl = async (url, options) => {
    if (url.endsWith('/token')) return reply({ token: 't', expire: '2099-01-01 00:00:00' })
    const { barcode } = JSON.parse(options.body)
    asked.push([url.endsWith('/hook') ? 'hook' : 'track', ...barcode])
    return reply(url.endsWith('/hook') ? { status: true } : { response: { items: Object.fromEntries(barcode.map((code) => [code, [{ status }]])) } })
  }
  const only = barcodesFromHook({ items: [{ barcode: 'ex123456789th', status: '501' }, { barcode: 'EX000000000TH', status: '501' }, { barcode: 'x' }, null] })
  assert.deepEqual(only, ['EX123456789TH', 'EX000000000TH'])
  await trackShippedParcels({ apiToken: 'x', fetchImpl, only })
  assert.equal(order('a').flow.step, 'shipped', 'a claimed delivery alone closes nothing')
  status = '501'
  assert.equal((await subscribeShippedParcels({ apiToken: 'x', fetchImpl })).subscribed, 2)
  assert.equal((await subscribeShippedParcels({ apiToken: 'x', fetchImpl })).subscribed, 0)
  await trackShippedParcels({ apiToken: 'x', fetchImpl, only })
  assert.deepEqual([order('a').flow.step, order('b').flow.step], ['closed', 'shipped'])
  assert.deepEqual(asked, [['track', 'EX123456789TH'], ['hook', 'EX123456789TH', 'EX987654321TH'], ['track', 'EX123456789TH']])
})
