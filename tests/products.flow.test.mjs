import assert from 'node:assert/strict'
import test from 'node:test'
import { createMemoryDatabaseAdapter } from './helpers/memory-database.mjs'

const previous = { user: process.env.SWEETIE_ADMIN_USERNAME, secret: process.env.SWEETIE_SESSION_SECRET }
process.env.SWEETIE_ADMIN_USERNAME = 'qa-admin'
process.env.SWEETIE_SESSION_SECRET = 'synthetic-session-secret'
const [{ default: handler }, { default: ordersHandler }, { createSessionToken }, { setDatabaseAdapterForTests }] = await Promise.all([
  import('../netlify/functions/products.mjs'),
  import('../netlify/functions/orders.mjs'),
  import('../netlify/lib/session.mjs'),
  import('../netlify/lib/database.mjs'),
])
setDatabaseAdapterForTests(createMemoryDatabaseAdapter())
const origin = 'https://synthetic.local'
const cookie = `sweetie_session=${createSessionToken('qa-admin', process.env.SWEETIE_SESSION_SECRET)}`
const call = (method, body, query = '') => handler(new Request(`${origin}/api/products${query}`, { method, headers: { cookie, origin, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }))

const saveOrder = (method, order) => ordersHandler(new Request(`${origin}/api/orders`, { method, headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ gid: 'dec', order }) }))
const flow = (extra = {}) => ({ step: 'ordered', payments: [], depositRequired: 0, shipMethod: 'registered', shipFee: 0, giftWrap: false, chinaShip: null, intlShip: null, address: null, ...extra })

test('products are tagged preorder, ready to ship or both', async () => {
  assert.equal((await handler(new Request(`${origin}/api/products`))).status, 401)
  assert.equal((await call('POST', { product: { name: '', isReady: true } })).status, 400)
  assert.equal((await call('POST', { product: { name: 'Bag', isReady: false, isPreorder: false } })).status, 400)
  assert.equal((await call('POST', { product: { name: 'Bag', isReady: true } })).status, 400)
  assert.equal((await call('POST', { product: { name: 'Bag', isReady: true, price: 0 } })).status, 400)
  assert.equal((await call('POST', { product: { name: 'Bag', isPreorder: true } })).status, 400, 'a preorder needs its price')

  const created = await call('POST', { product: { name: ' Blue ribbon pouch ', isPreorder: true, isReady: true, preorderPrice: '420', preorderEstCost: '250', price: '450', image: 'data:image/webp;base64,AAAA' } })
  assert.equal(created.status, 201)
  const { product } = await created.json()
  assert.deepEqual(
    { name: product.name, isPreorder: product.isPreorder, isReady: product.isReady, preorderPrice: product.preorderPrice, preorderEstCost: product.preorderEstCost, price: product.price, stock: product.stock, lots: product.lots },
    { name: 'Blue ribbon pouch', isPreorder: true, isReady: true, preorderPrice: 420, preorderEstCost: 250, price: 450, stock: 0, lots: [] },
  )
  const updated = await call('PUT', { product: { ...product, isReady: false } })
  assert.equal(updated.status, 200)
  assert.equal((await updated.json()).product.isReady, false)
  assert.equal((await call('PUT', { product: { ...product, id: 'product-missing' } })).status, 404)
  assert.equal((await call('DELETE', null, `?id=${product.id}`)).status, 200)
  assert.deepEqual((await (await call('GET')).json()).products, [])
})

test('stock is added in lots, and orders take the oldest lot first at that lot’s own cost', async () => {
  const { product } = await (await call('POST', { product: { name: 'Bear keyring', isReady: true, price: 390 } })).json()
  const lotA = await call('POST', { lot: { productId: product.id, qty: 2, costRMB: 45, rate: 5, chinaShip: 20, receivedAt: 1000 } })
  assert.equal(lotA.status, 201)
  const lotB = await (await call('POST', { lot: { productId: product.id, qty: 5, costRMB: 45, rate: 5.2, chinaShip: 25, salePrice: 390, receivedAt: 2000 } })).json()
  assert.deepEqual(lotB.product.lots.map((lot) => [lot.qtyIn, lot.costTHB, lot.unitCost]), [[2, 225, 235], [5, 234, 239]])
  assert.equal(lotB.product.stock, 7)
  assert.equal((await call('POST', { lot: { productId: product.id, qty: 0, costTHB: 1 } })).status, 400)

  const stockNow = async () => (await (await call('GET')).json()).products.find((item) => item.id === product.id)
  const line = (quantity) => ({ itemName: 'Bear keyring', quantity, salePrice: 390 * quantity, images: [], attributes: [], productId: product.id, fulfillment: 'ready' })

  const created = await saveOrder('POST', { lineName: 'mint', lines: [line(3)], flow: flow({ payments: [{ amount: 1170 }] }) })
  assert.equal(created.status, 201)
  const { orderId, order } = await created.json()
  assert.equal(order.lines[0].costTHB, 2 * 235 + 239)
  assert.equal(order.profitAmount, 1170 - 709)
  assert.equal(order.paymentStatus, 'จ่ายเต็ม')
  assert.equal(order.shippingStatus, 'รอส่ง')
  assert.deepEqual((await stockNow()).lots.map((lot) => lot.qtyLeft), [0, 4])

  // An edit gives the units back and takes them again, so the cost stays FIFO.
  const smaller = await (await saveOrder('PUT', { id: orderId, lineName: 'mint', lines: [line(1)], flow: flow() })).json()
  assert.equal(smaller.order.lines[0].costTHB, 235)
  assert.deepEqual((await stockNow()).lots.map((lot) => lot.qtyLeft), [1, 5])

  const tooMany = await saveOrder('PUT', { id: orderId, lineName: 'mint', lines: [line(8)], flow: flow() })
  assert.equal(tooMany.status, 409)
  assert.deepEqual((await tooMany.json()).products, [{ id: product.id, name: 'Bear keyring', stock: 7 }])
  assert.equal((await stockNow()).stock, 6)

  // Lots something was taken from cannot be deleted; untouched ones can.
  const [usedLot, freshLot] = (await stockNow()).lots
  assert.equal((await call('DELETE', null, `?lot=${usedLot.id}`)).status, 409)
  const removed = await call('POST', { remove: { productId: product.id, qty: 1, reason: 'ชำรุด' } })
  assert.equal(removed.status, 200)
  assert.deepEqual((await removed.json()).product.lots.map((lot) => lot.qtyLeft), [0, 5])
  assert.equal((await call('POST', { remove: { productId: product.id, qty: 1 } })).status, 400, 'a reason is required')

  // Cancelling gives the stock back and records the refund; a cancelled order is final.
  const cancelled = await (await saveOrder('PUT', { id: orderId, lineName: 'mint', lines: [line(1)], flow: flow({ payments: [{ amount: 390 }, { amount: -390 }], cancelled: { reason: 'ลูกค้ายกเลิก', refund: 390 } }) })).json()
  assert.equal(cancelled.order.shippingStatus, 'ยกเลิก')
  assert.equal(cancelled.order.totalSales, 0)
  assert.equal(cancelled.order.lines.reduce((sum, item) => sum + item.profitAmount, 0), 0, 'a fully refunded order adds no profit to the month')
  assert.equal((await stockNow()).stock, 6)
  assert.equal((await saveOrder('PUT', { id: orderId, lineName: 'mint', lines: [line(1)], flow: flow() })).status, 409)
  assert.equal((await call('DELETE', null, `?lot=${freshLot.id}`)).status, 200, 'lot B was never taken from')
  assert.equal((await stockNow()).stock, 1)
})

test('a preorder gets its real cost when bought; deposit, shipping and discount set what is still owed', async () => {
  const { product } = await (await call('POST', { product: { name: 'Satin bow', isPreorder: true, isReady: false, preorderPrice: 700, preorderEstCost: 400 } })).json()
  const line = (extra = {}) => ({ itemName: 'Satin bow', quantity: 2, salePrice: 1400, estCost: 800, images: [], attributes: [], productId: product.id, fulfillment: 'preorder', ...extra })
  const order = { lineName: 'mint', campaignDiscount: 100, exchangeRate: 5.1, lines: [line()] }

  const created = await (await saveOrder('POST', { ...order, flow: flow({ depositRequired: 500, payments: [{ amount: 500 }] }) })).json()
  assert.equal(created.order.profitAmount, null, 'no real cost yet')
  assert.equal(created.order.paymentStatus, 'มัดจำ')
  assert.equal(created.order.depositTotal, 800)
  assert.equal(created.order.shippingStatus, 'ยังไม่ได้สั่ง')
  assert.equal(created.order.lines[0].estCost, 800)

  const arrived = await (await saveOrder('PUT', { ...order, id: created.orderId, lines: [line({ costRMB: 90 })], flow: flow({ step: 'shipMethod', depositRequired: 500, payments: [{ amount: 500 }], chinaShip: 30, intlShip: 65, shipMethod: 'ems', shipFee: 30, giftWrap: true }) })).json()
  assert.equal(arrived.order.lines[0].costTHB, 918)
  assert.equal(arrived.order.profitAmount, 1400 - 918 - 100 - 30 - 65)
  assert.equal(arrived.order.depositTotal, 1300 + 30 - 500)
  assert.equal(arrived.order.shippingStatus, 'ถึงไทยแล้ว')

  // Cancelled after buying: putting the goods into stock makes a lot at their real cost instead of a loss.
  const cancelled = await (await saveOrder('PUT', { ...order, id: created.orderId, lines: [line({ costRMB: 90 })], flow: flow({ step: 'arrived', payments: [{ amount: 500 }], chinaShip: 30, intlShip: 65, cancelled: { reason: 'ลูกค้ายกเลิก', refund: 0, restockPreorder: true } }) })).json()
  assert.equal(cancelled.order.flow.restockedLotIds.length, 1)
  assert.equal(cancelled.order.profitAmount, 500 - 95)
  assert.equal(cancelled.order.lines.reduce((sum, item) => sum + item.profitAmount, 0) - cancelled.order.campaignDiscount, 500 - 95)
  const stocked = (await (await call('GET')).json()).products.find((item) => item.id === product.id)
  assert.deepEqual(stocked.lots.map((lot) => [lot.qtyIn, lot.unitCost]), [[2, 459]])
})

test('ready items not from stock still need a cost; bad flows are refused', async () => {
  const item = (extra) => ({ itemName: 'Bow', quantity: 1, salePrice: 200, images: [], attributes: [], ...extra })
  const missingCost = await saveOrder('POST', { lineName: 'pound', lines: [item({ fulfillment: 'ready', costRMB: null })], flow: flow() })
  assert.equal(missingCost.status, 400)
  assert.equal((await missingCost.json()).code, 'ready_cost_required')
  assert.equal((await saveOrder('POST', { lineName: 'pound', lines: [item({})], flow: flow({ payments: [{ amount: 'x' }] }) })).status, 400)
  assert.equal((await saveOrder('POST', { lineName: 'pound', lines: [item({})], flow: flow({ shipFee: -1 }) })).status, 400)
  const shipped = await (await saveOrder('POST', { lineName: 'pound', trackingNo: 'TH123', lines: [item({})], flow: flow({ step: 'shipped', shipMethod: 'grab', shipFee: 50 }) })).json()
  assert.equal(shipped.order.flow.shipFee, 0, 'Grab is paid by the customer on delivery')
  assert.equal(shipped.order.trackingNo, 'TH123')
  assert.equal((await saveOrder('POST', { lineName: 'pound', trackingNo: 'x'.repeat(121), lines: [item({})] })).status, 400)
})

test('a customer’s address is remembered for their next order', async () => {
  const { default: contactsHandler } = await import('../netlify/functions/line-contacts.mjs')
  const put = (body) => contactsHandler(new Request(`${origin}/api/line-contacts`, { method: 'PUT', headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify(body) }))
  assert.equal((await put({ lineUserId: 'U0123', address: { text: '' } })).status, 400)
  assert.equal((await put({ lineUserId: 'U0123', address: { name: 'Synthetic Person', phone: '0800000000', text: '1 Example Road' } })).status, 200)
  const contacts = (await (await contactsHandler(new Request(`${origin}/api/line-contacts`, { headers: { cookie } }))).json()).contacts
  assert.deepEqual(contacts.find((contact) => contact.lineUserId === 'U0123').address, { name: 'Synthetic Person', phone: '0800000000', text: '1 Example Road' })
})

test.after(() => {
  setDatabaseAdapterForTests(null)
  process.env.SWEETIE_ADMIN_USERNAME = previous.user
  process.env.SWEETIE_SESSION_SECRET = previous.secret
  if (previous.user === undefined) delete process.env.SWEETIE_ADMIN_USERNAME
  if (previous.secret === undefined) delete process.env.SWEETIE_SESSION_SECRET
})

test('an order keeps the account paid into, the postage the shop paid, a note and a planned ship date', async () => {
  const item = { itemName: 'Shoes', quantity: 1, salePrice: 3090, images: [], attributes: [], fulfillment: 'preorder', costRMB: 500 }
  const base = { lineName: 'pound', exchangeRate: 5, lines: [item] }
  const extras = { postCost: 80, note: ' ส่งพร้อมออเดอร์หน้า ', shipOn: '2027-01-31', payments: [{ amount: 2000, channel: 'kshop' }, { amount: 1090, channel: 'nonsense' }] }
  const { order } = await (await saveOrder('POST', { ...base, flow: flow(extras) })).json()
  assert.deepEqual(order.flow.payments.map((payment) => payment.channel), ['kshop', ''])
  assert.equal(order.flow.note, 'ส่งพร้อมออเดอร์หน้า')
  assert.equal(order.flow.shipOn, '2027-01-31')
  assert.equal(order.profitAmount, 3090 - 2500 - 80, 'postage the shop paid comes off the profit')
  assert.equal(order.depositTotal, 0, 'and is not charged to the customer')

  const plain = await (await saveOrder('POST', { ...base, flow: flow({ shipOn: '2027-02-31' }) })).json()
  assert.equal(plain.order.flow.postCost, null)
  assert.equal(plain.order.flow.shipOn, '', 'a day that does not exist is dropped')
  assert.equal(plain.order.profitAmount, 590)
  assert.equal((await saveOrder('POST', { ...base, flow: flow({ postCost: -1 }) })).status, 400)
})

test('saving an order that was open while a slip arrived keeps the slip payment', async () => {
  const send = (order, knownPaymentIds) => ordersHandler(new Request(`${origin}/api/orders`, { method: 'PUT', headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ gid: 'dec', order, knownPaymentIds }) })).then((response) => response.json())
  const payment = (id, amount) => ({ id, amount, at: 1, note: '', channel: '' })
  const base = { id: 'slip-race', lineName: 'Test', customerName: '', exchangeRate: 5, lines: [{ itemName: 'Item', quantity: 1, salePrice: 500, fulfillment: 'preorder' }] }
  const flow = (payments, step = 'ordered') => ({ v: 2, step, payments, shipMethod: 'registered', shipFee: 0 })
  await send({ ...base, flow: flow([payment('p1', 100), payment('slip-1', 400)]) }, [])

  // The admin's page only knew p1, then moved the order on a step.
  const kept = await send({ ...base, flow: flow([payment('p1', 100)], 'purchased') }, ['p1'])
  assert.deepEqual(kept.order.flow.payments.map((item) => item.id), ['p1', 'slip-1'])
  assert.equal(kept.order.flow.step, 'purchased')
  assert.equal(kept.order.depositTotal, 0)

  // Deleting a payment the page did know still works.
  const removed = await send({ ...base, flow: flow([payment('p1', 100)], 'purchased') }, ['p1', 'slip-1'])
  assert.deepEqual(removed.order.flow.payments.map((item) => item.id), ['p1'])
  assert.equal(removed.order.depositTotal, 400)
})
