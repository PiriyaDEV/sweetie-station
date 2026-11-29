import assert from 'node:assert/strict'
import test from 'node:test'
import { createMemoryDatabaseAdapter } from './helpers/memory-database.mjs'

const environmentKeys = ['SWEETIE_ADMIN_USERNAME', 'SWEETIE_ADMIN_PASSWORD', 'SWEETIE_SESSION_SECRET']
const previousEnvironment = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]))
process.env.SWEETIE_ADMIN_USERNAME = 'qa-admin'
process.env.SWEETIE_ADMIN_PASSWORD = 'qa-password'
process.env.SWEETIE_SESSION_SECRET = 'synthetic-session-secret'
const database = createMemoryDatabaseAdapter()
database.addSheet({ id: 'may', title: 'ยอดขาย May', kind: 'sales', monthKey: 'may', year: 2026 })
const [{ default: ordersHandler }, { default: sheetsHandler }, { createSessionToken }, { setDatabaseAdapterForTests }] = await Promise.all([
  import('../netlify/functions/orders.mjs'),
  import('../netlify/functions/sheets.mjs'),
  import('../netlify/lib/session.mjs'),
  import('../netlify/lib/database.mjs'),
])
setDatabaseAdapterForTests(database)
const cookie = `sweetie_session=${createSessionToken('qa-admin', process.env.SWEETIE_SESSION_SECRET)}`
const image = 'data:image/webp;base64,U1lOVEhFVElD'
const order = {
  id: 'qa-order-1', sheetRow: 0, day: '2026-05-01', lineName: 'Synthetic Line', customerName: 'Synthetic Customer',
  paymentStatus: 'ยังไม่ได้ชำระ', shippingStatus: 'ยังไม่ได้สั่ง', totalSales: 150, grossSales: 150,
  quantity: 2, bankTotal: 25, depositTotal: 125, profitAmount: null, profitPercent: null,
  exchangeRate: 5.02, isCampaign: true, campaignDiscount: 10,
  lines: [
    { row: 0, itemName: '', quantity: 1, salePrice: 100, bankAmount: 25, depositAmount: 75, profitAmount: null, images: [image], attributes: [] },
    { row: 0, itemName: '', quantity: 1, salePrice: 50, bankAmount: 0, depositAmount: 50, profitAmount: null, images: [], attributes: [] },
  ],
}
const postOrder = (payload, method = 'POST') => ordersHandler(new Request('https://synthetic.local/api/orders', {
  method,
  headers: { cookie, origin: 'https://synthetic.local', 'content-type': 'application/json' },
  body: JSON.stringify(payload),
}))

test('orders and app sheets read/write through Netlify Database storage', async () => {
  try {
    const created = await postOrder({ gid: 'may', order })
    assert.equal(created.status, 201)
    const createdBody = await created.json()
    assert.equal(createdBody.orderId, 'qa-order-1')
    assert.deepEqual(createdBody.rowNumbers, [2, 3])

    const pageResponse = await sheetsHandler(new Request('https://synthetic.local/api/sheets?gid=may&offset=0&limit=20', { headers: { cookie } }))
    assert.equal(pageResponse.status, 200)
    const page = await pageResponse.json()
    assert.equal(page.orders.length, 1)
    assert.equal(page.orders[0].lines[0].images[0], image)

    const updatedOrder = structuredClone(order)
    updatedOrder.sheetRow = 2
    updatedOrder.lines[0].row = 2
    updatedOrder.lines[1].row = 3
    updatedOrder.lines.push({ row: 0, itemName: '', quantity: 1, salePrice: 25, bankAmount: 0, depositAmount: 25, profitAmount: null, images: [], attributes: [] })
    updatedOrder.lines[0].salePrice = 110
    updatedOrder.totalSales = 160
    const updated = await postOrder({ gid: 'may', order: updatedOrder }, 'PUT')
    assert.equal(updated.status, 200)
    assert.deepEqual((await updated.json()).rowNumbers, [2, 3, 4])

    const createSheetResponse = await sheetsHandler(new Request('https://synthetic.local/api/sheets', {
      method: 'POST',
      headers: { cookie, origin: 'https://synthetic.local', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'QA Custom Sheet', kind: 'sales', monthKey: 'may', year: 2026, templateGid: 'may' }),
    }))
    assert.equal(createSheetResponse.status, 201)
    const createdSheet = await createSheetResponse.json()
    assert.match(createdSheet.sheet.sheetId, /^custom-/)
    assert.equal((await sheetsHandler(new Request(`https://synthetic.local/api/sheets?gid=${createdSheet.sheet.sheetId}&offset=0&limit=20`, { headers: { cookie } }))).status, 200)
  } finally {
    setDatabaseAdapterForTests(null)
    for (const key of environmentKeys) {
      if (previousEnvironment[key] === undefined) delete process.env[key]
      else process.env[key] = previousEnvironment[key]
    }
  }
})
