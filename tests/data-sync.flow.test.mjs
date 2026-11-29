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
database.addOrder('may', {
  id: 'master:may:2', sheetRow: 2, day: '2026-05-01', lineName: 'Synthetic Line', customerName: 'Synthetic Customer',
  paymentStatus: 'ยังไม่ได้ชำระ', shippingStatus: 'ยังไม่ได้สั่ง', totalSales: 200, grossSales: 200, bankTotal: 0,
  depositTotal: 0, profitAmount: null, profitPercent: null, quantity: 2,
  lines: [{ row: 2, itemName: '', quantity: 2, salePrice: 100, images: ['data:image/webp;base64,U1lOVEhFVElD'], attributes: [] }],
})

const [{ default: dataHandler }, { default: sheetsHandler }, { createSessionToken }, { setDatabaseAdapterForTests }] = await Promise.all([
  import('../netlify/functions/data.mjs'),
  import('../netlify/functions/sheets.mjs'),
  import('../netlify/lib/session.mjs'),
  import('../netlify/lib/database.mjs'),
])
setDatabaseAdapterForTests(database)
const token = createSessionToken('qa-admin', process.env.SWEETIE_SESSION_SECRET)
const cookie = `sweetie_session=${token}`
const base = 'https://synthetic.local/.netlify/functions/data'
const put = (snapshot) => dataHandler(new Request(base, {
  method: 'PUT',
  headers: { cookie, origin: 'https://synthetic.local', 'content-type': 'application/json' },
  body: JSON.stringify(snapshot),
}))

const snapshot = {
  version: 1,
  localOrdersBySheet: { may: [] },
  monthlyExpensesBySheet: { may: [{ id: 'qa-expense-1', category: 'shipping', description: 'Synthetic shipping', amount: 25 }] },
  monthlyExpenseRevisionsBySheet: { may: 1 },
  localSheets: [],
  exchangeRate: 5.02,
  language: 'en',
  updatedAt: 1,
}

test('app state persists in Netlify Database and sheet page returns structured orders with images', async () => {
  try {
    const saved = await put(snapshot)
    assert.equal(saved.status, 200)
    assert.equal((await saved.json()).storage, 'netlify-database')

    const read = await dataHandler(new Request(base, { headers: { cookie } }))
    assert.equal(read.status, 200)
    const body = await read.json()
    assert.equal(body.storage, 'netlify-database')
    assert.equal(body.snapshot.language, 'en')
    assert.equal(body.snapshot.monthlyExpensesBySheet.may[0].amount, 25)

    const page = await sheetsHandler(new Request('https://synthetic.local/api/sheets?gid=may&offset=0&limit=10', { headers: { cookie } }))
    assert.equal(page.status, 200)
    const orders = await page.json()
    assert.equal(orders.orders[0].id, 'master:may:2')
    assert.equal(orders.orders[0].lines[0].itemName, '')
    assert.deepEqual(orders.orders[0].lines[0].images, ['data:image/webp;base64,U1lOVEhFVElD'])
    assert.equal(orders.hasMore, false)

    database.addSheet({ id: 'large', title: 'Synthetic large sheet', kind: 'sales', monthKey: 'jun', year: 2026 })
    for (let index = 0; index < 1002; index += 1) {
      database.addOrder('large', {
        id: `large-${index}`, sheetRow: index + 2, day: '2026-06-01', lineName: '', customerName: '',
        paymentStatus: '', shippingStatus: '', totalSales: 10, grossSales: 10, bankTotal: 0, depositTotal: 0,
        profitAmount: 2, profitPercent: 20, quantity: 1, lines: [],
      })
    }
    const allOrders = []
    let offset = 0
    let hasMore = true
    while (hasMore) {
      const pageResponse = await sheetsHandler(new Request(`https://synthetic.local/api/sheets?gid=large&offset=${offset}&limit=1000`, { headers: { cookie } }))
      assert.equal(pageResponse.status, 200)
      const page = await pageResponse.json()
      allOrders.push(...page.orders)
      hasMore = page.hasMore
      offset = page.nextOffset ?? offset
    }
    assert.equal(allOrders.length, 1002)
    assert.equal(allOrders[0].id, 'large-0')
    assert.equal(allOrders.at(-1).id, 'large-1001')
  } finally {
    setDatabaseAdapterForTests(null)
    for (const key of environmentKeys) {
      if (previousEnvironment[key] === undefined) delete process.env[key]
      else process.env[key] = previousEnvironment[key]
    }
  }
})
