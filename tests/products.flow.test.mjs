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

test('admin can add, edit, list and delete stock products', async () => {
  assert.equal((await handler(new Request(`${origin}/api/products`))).status, 401)
  assert.equal((await call('POST', { product: { name: '', price: 1, stock: 1 } })).status, 400)
  assert.equal((await call('POST', { product: { name: 'Bag', price: -1, stock: 1 } })).status, 400)

  const created = await call('POST', { product: { name: ' Blue ribbon pouch ', price: '450', costRMB: '38.5', stock: '3', image: 'data:image/webp;base64,AAAA' } })
  assert.equal(created.status, 201)
  const { product } = await created.json()
  assert.deepEqual({ name: product.name, price: product.price, costRMB: product.costRMB, stock: product.stock }, { name: 'Blue ribbon pouch', price: 450, costRMB: 38.5, stock: 3 })

  const updated = await call('PUT', { product: { ...product, stock: 1, costRMB: '' } })
  assert.equal(updated.status, 200)
  assert.deepEqual(((await updated.json()).product), { ...product, stock: 1, costRMB: null, updatedAt: (await (await call('GET')).json()).products[0].updatedAt })
  assert.equal((await call('PUT', { product: { ...product, id: 'product-missing' } })).status, 404)

  assert.equal((await call('DELETE', null, `?id=${product.id}`)).status, 200)
  assert.deepEqual((await (await call('GET')).json()).products, [])
})

test('saving an order takes picked items out of stock, and edits only move the difference', async () => {
  const { product } = await (await call('POST', { product: { name: 'Charm', price: 120, stock: 3 } })).json()
  const stockNow = async () => (await (await call('GET')).json()).products.find((item) => item.id === product.id).stock
  const line = (quantity, extra = {}) => ({ itemName: 'Charm', quantity, salePrice: 120 * quantity, bankAmount: 0, depositAmount: 0, profitAmount: null, profitPercent: null, images: [], attributes: [], productId: product.id, ...extra })
  const saveOrder = (method, order) => ordersHandler(new Request(`${origin}/api/orders`, { method, headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ gid: 'dec', order }) }))

  const created = await saveOrder('POST', { lineName: 'pound', lines: [line(2)] })
  assert.equal(created.status, 201)
  const { orderId } = await created.json()
  assert.equal(await stockNow(), 1)

  assert.equal((await saveOrder('PUT', { id: orderId, lineName: 'pound', lines: [line(3)] })).status, 200)
  assert.equal(await stockNow(), 0)

  const tooMany = await saveOrder('PUT', { id: orderId, lineName: 'pound', lines: [line(5)] })
  assert.equal(tooMany.status, 409)
  assert.deepEqual((await tooMany.json()).products, [{ id: product.id, name: 'Charm', stock: 0 }])
  assert.equal(await stockNow(), 0)

  // Swapping the item for one not from stock gives the units back.
  assert.equal((await saveOrder('PUT', { id: orderId, lineName: 'pound', lines: [line(1, { productId: undefined, itemName: 'Custom' })] })).status, 200)
  assert.equal(await stockNow(), 3)
})

test('ready-to-ship items need a cost; preorder items and tracking numbers are saved as given', async () => {
  const item = (extra) => ({ itemName: 'Bow', quantity: 1, salePrice: 200, bankAmount: 0, depositAmount: 0, profitAmount: null, profitPercent: null, images: [], attributes: [], ...extra })
  const saveOrder = (method, order) => ordersHandler(new Request(`${origin}/api/orders`, { method, headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify({ gid: 'dec', order }) }))

  const missingCost = await saveOrder('POST', { lineName: 'pound', lines: [item({ fulfillment: 'ready', costRMB: null })] })
  assert.equal(missingCost.status, 400)
  assert.equal((await missingCost.json()).code, 'ready_cost_required')

  const created = await saveOrder('POST', { lineName: 'pound', shippingStatus: 'ยังไม่ได้สั่ง', lines: [item({ fulfillment: 'ready', costRMB: 20 }), item({ fulfillment: 'preorder', costRMB: null })] })
  assert.equal(created.status, 201)
  const { orderId } = await created.json()
  const shipped = await saveOrder('PUT', { id: orderId, lineName: 'pound', shippingStatus: 'ส่งแล้ว', trackingNo: 'TH123', lines: [item({ fulfillment: 'ready', costRMB: 20 }), item({ fulfillment: 'preorder', costRMB: 35 })] })
  assert.equal(shipped.status, 200)
  assert.equal((await saveOrder('PUT', { id: orderId, lineName: 'pound', trackingNo: 'x'.repeat(121), lines: [item({})] })).status, 400)
})

test.after(() => {
  setDatabaseAdapterForTests(null)
  process.env.SWEETIE_ADMIN_USERNAME = previous.user
  process.env.SWEETIE_SESSION_SECRET = previous.secret
  if (previous.user === undefined) delete process.env.SWEETIE_ADMIN_USERNAME
  if (previous.secret === undefined) delete process.env.SWEETIE_SESSION_SECRET
})
