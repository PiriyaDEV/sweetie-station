import { randomUUID } from 'node:crypto'
import { getDatabase } from '@netlify/database'

let testAdapter
let cachedPool

export function setDatabaseAdapterForTests(adapter) {
  testAdapter = adapter
  cachedPool = undefined
}

function pool() {
  if (testAdapter) return testAdapter.pool ?? null
  if (!cachedPool) cachedPool = getDatabase().pool
  return cachedPool
}

export function getDatabasePool() {
  const databasePool = pool()
  if (!databasePool) throw new Error('A real Netlify Database connection is not configured.')
  return databasePool
}

function numeric(value, fallback = 0) {
  if (value == null || value === '') return fallback
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export function resolveOrderLineImages({ sourceType, lineImages, sourceImages }) {
  const storedImages = Array.isArray(lineImages) ? lineImages : null
  if (storedImages?.length || (storedImages !== null && sourceType !== 'master')) return storedImages ?? []
  return Array.isArray(sourceImages) ? sourceImages : []
}

function asOrder(row, lines) {
  return {
    id: row.id,
    sheetRow: numeric(row.sheet_row),
    day: row.day || '',
    lineName: row.line_name || '',
    lineUserId: row.line_user_id || undefined,
    customerName: row.customer_name || '',
    paymentStatus: row.payment_status || '',
    shippingStatus: row.shipping_status || '',
    trackingNo: row.tracking_no || '',
    lines,
    totalSales: numeric(row.total_sales),
    grossSales: numeric(row.gross_sales),
    exchangeRate: row.exchange_rate == null ? undefined : numeric(row.exchange_rate),
    isCampaign: Boolean(row.is_campaign),
    campaignDiscount: numeric(row.campaign_discount),
    bankTotal: numeric(row.bank_total),
    depositTotal: numeric(row.deposit_total),
    profitAmount: row.profit_amount == null ? null : numeric(row.profit_amount),
    profitPercent: row.profit_percent == null ? null : numeric(row.profit_percent),
    quantity: numeric(row.quantity),
    isOverride: row.source_type === 'override',
    isLocal: row.source_type === 'app',
    updatedAt: numeric(row.updated_at),
  }
}

export async function readAppState() {
  if (testAdapter) return testAdapter.readAppState()
  const result = await pool().query('SELECT snapshot FROM app_state WHERE id = $1', ['shared'])
  return result.rows[0]?.snapshot ?? null
}

export async function writeAppState(snapshot) {
  if (testAdapter) return testAdapter.writeAppState(snapshot)
  const updatedAt = Number(snapshot.updatedAt) || Date.now()
  await pool().query(
    `INSERT INTO app_state (id, snapshot, updated_at) VALUES ('shared', $1::jsonb, $2)
     ON CONFLICT (id) DO UPDATE SET snapshot = EXCLUDED.snapshot, updated_at = EXCLUDED.updated_at`,
    [JSON.stringify(snapshot), updatedAt],
  )
  return { updatedAt }
}

export async function listOrdersPage(sheetId, offset = 0, limit = 120) {
  if (testAdapter) return testAdapter.listOrdersPage(sheetId, offset, limit)
  const db = pool()
  const countResult = await db.query('SELECT COUNT(*)::int AS total FROM orders WHERE sheet_id = $1', [sheetId])
  const total = Number(countResult.rows[0]?.total || 0)
  const orderResult = await db.query(
    `SELECT id, sheet_id, sheet_row, day, line_name, line_user_id, customer_name,
            payment_status, shipping_status, exchange_rate, is_campaign, campaign_discount,
            gross_sales, total_sales, bank_total, deposit_total, profit_amount, profit_percent,
            quantity, source_type, updated_at, tracking_no
       FROM orders WHERE sheet_id = $1
      ORDER BY sheet_row ASC, id ASC OFFSET $2 LIMIT $3`,
    [sheetId, offset, limit],
  )
  const ids = orderResult.rows.map((row) => row.id)
  let linesByOrder = new Map()
  if (ids.length) {
    const linesResult = await db.query(
      `SELECT l.order_id, l.id, l.line_index, l.source_row, l.item_name, l.image_name,
              l.quantity, l.sale_price, l.bank_amount, l.deposit_amount, l.profit_amount,
              l.profit_percent, l.cost_rmb, l.cost_thb, l.product_id, l.fulfillment, o.source_type,
              l.images AS line_images, r.images AS source_images, l.attributes
         FROM order_lines l
         JOIN orders o ON o.id = l.order_id
         LEFT JOIN master_rows r ON r.tab_id = l.source_tab_id AND r.row_number = l.source_row
        WHERE l.order_id = ANY($1::text[])
        ORDER BY l.order_id, l.line_index`,
      [ids],
    )
    linesByOrder = new Map(ids.map((id) => [id, []]))
    for (const line of linesResult.rows) {
      linesByOrder.get(line.order_id)?.push({
        row: numeric(line.source_row),
        itemName: line.item_name || '',
        imageName: line.image_name || undefined,
        quantity: numeric(line.quantity),
        salePrice: numeric(line.sale_price),
        bankAmount: numeric(line.bank_amount),
        depositAmount: numeric(line.deposit_amount),
        profitAmount: line.profit_amount == null ? null : numeric(line.profit_amount),
        profitPercent: line.profit_percent == null ? null : numeric(line.profit_percent),
        costRMB: line.cost_rmb == null ? null : numeric(line.cost_rmb),
        costTHB: line.cost_thb == null ? null : numeric(line.cost_thb),
        productId: line.product_id || undefined,
        fulfillment: line.fulfillment === 'ready' ? 'ready' : 'preorder',
        images: resolveOrderLineImages({ sourceType: line.source_type, lineImages: line.line_images, sourceImages: line.source_images }),
        attributes: Array.isArray(line.attributes) ? line.attributes : [],
      })
    }
  }
  const orders = orderResult.rows.map((row) => asOrder(row, linesByOrder.get(row.id) || []))
  return {
    orders,
    hasMore: offset + orders.length < total,
    nextOffset: offset + orders.length < total ? offset + orders.length : null,
  }
}

export class InsufficientStockError extends Error {
  constructor(products) {
    super(`Not enough stock for: ${products.map((product) => product.name).join(', ')}`)
    this.name = 'InsufficientStockError'
    this.products = products
  }
}

const PRODUCT_ID = /^product-[\w-]{1,80}$/

/** Units per stock product in a list of order lines. */
export function stockUsage(lines) {
  const usage = new Map()
  for (const line of lines) {
    const productId = typeof line.productId === 'string' && PRODUCT_ID.test(line.productId) ? line.productId : null
    if (!productId) continue
    usage.set(productId, (usage.get(productId) ?? 0) + Math.max(0, Math.round(Number(line.quantity) || 0)))
  }
  return usage
}

/** Stock change per product (positive takes stock out) when an order's lines go from `before` to `after`. */
export function stockDeltas(before, after) {
  const deltas = new Map()
  for (const [id, units] of after) deltas.set(id, units - (before.get(id) ?? 0))
  for (const [id, units] of before) if (!after.has(id)) deltas.set(id, -units)
  return [...deltas.entries()].filter(([, delta]) => delta !== 0).sort(([a], [b]) => a.localeCompare(b))
}

export async function upsertOrder(sheetId, order, isUpdate = false) {
  if (testAdapter) return testAdapter.upsertOrder(sheetId, order, isUpdate)
  const db = pool()
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const sheetResult = await client.query('SELECT id, source_tab_id FROM app_sheets WHERE id = $1 AND is_active = TRUE', [sheetId])
    if (!sheetResult.rows.length) throw new Error('The selected app sheet does not exist.')
    const sheet = sheetResult.rows[0]
    const orderId = String(order.id || `app:${randomUUID()}`)
    const existingResult = await client.query('SELECT * FROM orders WHERE id = $1 AND sheet_id = $2', [orderId, sheetId])
    const existing = existingResult.rows[0]
    const sourceRow = existing?.sheet_row || (Number(order.sheetRow) > 0 ? Number(order.sheetRow) : null)
    let firstRow = sourceRow
    if (!firstRow) {
      const rowResult = await client.query('SELECT COALESCE(MAX(sheet_row), 1) + 1 AS next_row FROM orders WHERE sheet_id = $1', [sheetId])
      firstRow = Number(rowResult.rows[0]?.next_row || 2)
    }
    const sourceType = existing?.source_type === 'master' || existing?.source_type === 'override' ? 'override' : 'app'
    const now = Date.now()
    await client.query(
      `INSERT INTO orders (
        id, sheet_id, source_tab_id, source_key, source_type, sheet_row, day, line_name, line_user_id,
        customer_name, payment_status, shipping_status, exchange_rate, is_campaign, campaign_discount,
        gross_sales, total_sales, bank_total, deposit_total, profit_amount, profit_percent, quantity,
        sync_run_id, created_at, updated_at, tracking_no
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)
      ON CONFLICT (id) DO UPDATE SET
        source_type=EXCLUDED.source_type, sheet_row=EXCLUDED.sheet_row, day=EXCLUDED.day,
        line_name=EXCLUDED.line_name, line_user_id=EXCLUDED.line_user_id, customer_name=EXCLUDED.customer_name,
        payment_status=EXCLUDED.payment_status, shipping_status=EXCLUDED.shipping_status,
        exchange_rate=EXCLUDED.exchange_rate, is_campaign=EXCLUDED.is_campaign,
        campaign_discount=EXCLUDED.campaign_discount, gross_sales=EXCLUDED.gross_sales,
        total_sales=EXCLUDED.total_sales, bank_total=EXCLUDED.bank_total, deposit_total=EXCLUDED.deposit_total,
        profit_amount=EXCLUDED.profit_amount, profit_percent=EXCLUDED.profit_percent,
        quantity=EXCLUDED.quantity, updated_at=EXCLUDED.updated_at, tracking_no=EXCLUDED.tracking_no`,
      [
        orderId, sheetId, existing?.source_tab_id ?? sheet.source_tab_id ?? null, existing?.source_key ?? null,
        sourceType, firstRow, String(order.day ?? ''), String(order.lineName ?? ''), order.lineUserId ?? null,
        String(order.customerName ?? ''), String(order.paymentStatus ?? ''), String(order.shippingStatus ?? ''),
        order.exchangeRate ?? null, Boolean(order.isCampaign), Number(order.campaignDiscount) || 0,
        Number(order.grossSales ?? order.totalSales) || 0, Number(order.totalSales) || 0,
        Number(order.bankTotal) || 0, Number(order.depositTotal) || 0, order.profitAmount ?? null,
        order.profitPercent ?? null, Number(order.quantity) || 0, existing?.sync_run_id ?? null,
        existing?.created_at ?? now, now, String(order.trackingNo ?? '').trim().slice(0, 120),
      ],
    )
    // Take items picked from stock out of stock; on an edit, only the difference. Products deleted since are skipped.
    const previousLines = await client.query('SELECT product_id AS "productId", quantity FROM order_lines WHERE order_id = $1 AND product_id IS NOT NULL', [orderId])
    const short = []
    for (const [productId, delta] of stockDeltas(stockUsage(previousLines.rows), stockUsage(order.lines))) {
      const updated = await client.query('UPDATE stock_products SET stock = stock - $2, updated_at = $3 WHERE id = $1 AND stock - $2 >= 0 RETURNING id', [productId, delta, now])
      if (updated.rows.length) continue
      const product = await client.query('SELECT name, stock FROM stock_products WHERE id = $1', [productId])
      if (product.rows[0]) short.push({ id: productId, name: product.rows[0].name, stock: numeric(product.rows[0].stock) })
    }
    if (short.length) throw new InsufficientStockError(short)

    await client.query('DELETE FROM order_lines WHERE order_id = $1', [orderId])
    const rowNumbers = []
    for (let index = 0; index < order.lines.length; index += 1) {
      const line = order.lines[index]
      const rowNumber = Number(line.row) > 0 ? Number(line.row) : firstRow + index
      rowNumbers.push(rowNumber)
      await client.query(
        `INSERT INTO order_lines (
          id, order_id, line_index, source_tab_id, source_row, item_name, image_name,
          quantity, sale_price, bank_amount, deposit_amount, profit_amount, profit_percent,
          cost_rmb, cost_thb, images, attributes, product_id, fulfillment
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17::jsonb,$18,$19)`,
        [
          `${orderId}:${index}`, orderId, index, existing?.source_tab_id ?? sheet.source_tab_id ?? null,
          rowNumber, String(line.itemName ?? ''), line.imageName ?? null, Number(line.quantity) || 0,
          Number(line.salePrice) || 0, Number(line.bankAmount) || 0, Number(line.depositAmount) || 0,
          line.profitAmount ?? null, line.profitPercent ?? null, line.costRMB ?? null, line.costTHB ?? null,
          JSON.stringify(Array.isArray(line.images) ? line.images : []), JSON.stringify(Array.isArray(line.attributes) ? line.attributes : []),
          typeof line.productId === 'string' && PRODUCT_ID.test(line.productId) ? line.productId : null,
          line.fulfillment === 'ready' ? 'ready' : 'preorder',
        ],
      )
    }
    await client.query('COMMIT')
    return { orderId, rowNumbers }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

export async function createAppSheet({ name, kind, monthKey, year, templateSheetId }) {
  if (testAdapter) return testAdapter.createAppSheet({ name, kind, monthKey, year, templateSheetId })
  const db = pool()
  const id = `custom-${randomUUID()}`
  const now = Date.now()
  const result = await db.query(
    `INSERT INTO app_sheets (id,title,kind,month_key,year,custom_name,source_tab_id,display_order,is_active,next_row,updated_at)
     VALUES ($1,$2,$3,$4,$5,$2,NULL,COALESCE((SELECT MAX(display_order)+1 FROM app_sheets),0),TRUE,2,$6)
     RETURNING id,title`,
    [id, name, kind, monthKey, Number(year), now],
  )
  return { sheetId: result.rows[0].id, title: result.rows[0].title, templateSheetId }
}

export async function listLineContacts() {
  if (testAdapter) return testAdapter.listLineContacts()
  const result = await pool().query('SELECT line_user_id AS "lineUserId", display_name AS "displayName", picture_url AS "pictureUrl", updated_at AS "updatedAt" FROM line_contacts ORDER BY display_name')
  return result.rows
}

export async function importLineContactsIfEmpty(contacts) {
  if (testAdapter) return testAdapter.importLineContactsIfEmpty(contacts)
  const db = pool()
  const count = await db.query('SELECT COUNT(*)::int AS count FROM line_contacts')
  if (Number(count.rows[0]?.count || 0) > 0) return false
  for (const contact of contacts) {
    await db.query(
      `INSERT INTO line_contacts (line_user_id,display_name,picture_url,updated_at)
       VALUES ($1,$2,$3,$4) ON CONFLICT (line_user_id) DO NOTHING`,
      [contact.lineUserId, contact.displayName || '', contact.pictureUrl || '', Number(contact.updatedAt) || Date.now()],
    )
  }
  return true
}

export async function upsertLineContact(contact) {
  if (testAdapter) return testAdapter.upsertLineContact(contact)
  await pool().query(
    `INSERT INTO line_contacts (line_user_id,display_name,picture_url,updated_at) VALUES ($1,$2,$3,$4)
     ON CONFLICT (line_user_id) DO UPDATE SET display_name=EXCLUDED.display_name, picture_url=EXCLUDED.picture_url, updated_at=EXCLUDED.updated_at`,
    [contact.lineUserId, contact.displayName || '', contact.pictureUrl || '', Date.now()],
  )
}

export async function importLineMessagesIfEmpty(messages) {
  if (testAdapter) return testAdapter.importLineMessagesIfEmpty(messages)
  const db = pool()
  const count = await db.query('SELECT COUNT(*)::int AS count FROM line_messages')
  if (Number(count.rows[0]?.count || 0) > 0) return false
  for (const message of messages) {
    if (!message.messageId) continue
    await db.query(
      `INSERT INTO line_messages (message_id,line_user_id,sender,text,timestamp,unsent)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (message_id) DO NOTHING`,
      [String(message.messageId), String(message.lineUserId || ''), String(message.sender || ''), String(message.text || ''), Number(message.timestamp) || 0, Boolean(message.unsent)],
    )
  }
  return true
}

export async function listAppSheets() {
  if (testAdapter) return testAdapter.listAppSheets()
  const result = await pool().query('SELECT id,title,kind,month_key AS "monthKey",year,custom_name AS "customName",display_order AS "displayOrder" FROM app_sheets WHERE is_active=TRUE ORDER BY display_order,id')
  return result.rows
}

export async function getLegacyStateIfMissing(snapshot) {
  if (testAdapter) return testAdapter.getLegacyStateIfMissing(snapshot)
  const db = pool()
  const existing = await db.query('SELECT 1 FROM app_state WHERE id=$1', ['shared'])
  if (existing.rows.length) return false
  if (!snapshot) return false
  await db.query('INSERT INTO app_state (id,snapshot,updated_at) VALUES ($1,$2::jsonb,$3) ON CONFLICT (id) DO NOTHING', ['shared', JSON.stringify(snapshot), Number(snapshot.updatedAt) || Date.now()])
  return true
}

function asChatMessage(row) {
  return {
    messageId: row.message_id,
    lineUserId: row.line_user_id,
    sender: row.sender === 'admin' ? 'admin' : 'customer',
    type: row.message_type || 'text',
    text: row.text || '',
    payload: row.payload && typeof row.payload === 'object' ? row.payload : {},
    timestamp: numeric(row.timestamp),
    unsent: Boolean(row.unsent),
  }
}

/** Returns true when the message was new (not a LINE redelivery of one already stored). */
export async function insertLineMessage(message) {
  if (testAdapter) return testAdapter.insertLineMessage(message)
  const result = await pool().query(
    `INSERT INTO line_messages (message_id,line_user_id,sender,text,timestamp,unsent,message_type,payload,mark_as_read_token)
     VALUES ($1,$2,$3,$4,$5,FALSE,$6,$7::jsonb,$8) ON CONFLICT (message_id) DO NOTHING`,
    [String(message.messageId), String(message.lineUserId), message.sender === 'admin' ? 'admin' : 'customer', String(message.text ?? ''), Number(message.timestamp) || Date.now(), String(message.type || 'text'), JSON.stringify(message.payload ?? {}), typeof message.markAsReadToken === 'string' ? message.markAsReadToken : null],
  )
  return (result.rowCount ?? 0) > 0
}

export async function markLineMessagesUnsent(messageIds) {
  if (testAdapter) return testAdapter.markLineMessagesUnsent(messageIds)
  if (!messageIds.length) return
  await pool().query('UPDATE line_messages SET unsent = TRUE WHERE message_id = ANY($1::text[])', [messageIds])
}

/** One row per customer who has chatted, newest conversation first. */
export async function listChatThreads(limit = 200) {
  if (testAdapter) return testAdapter.listChatThreads(limit)
  const result = await pool().query(
    `WITH last AS (
       SELECT DISTINCT ON (line_user_id) line_user_id, text, message_type, sender, timestamp
         FROM line_messages WHERE line_user_id <> '' AND unsent = FALSE
        ORDER BY line_user_id, timestamp DESC
     ), unread AS (
       SELECT m.line_user_id, COUNT(*)::int AS unread
         FROM line_messages m LEFT JOIN line_chat_reads r ON r.line_user_id = m.line_user_id
        WHERE m.sender <> 'admin' AND m.unsent = FALSE AND m.timestamp > COALESCE(r.last_read_at, 0)
        GROUP BY m.line_user_id
     )
     SELECT last.line_user_id, COALESCE(c.display_name, '') AS display_name, COALESCE(c.picture_url, '') AS picture_url,
            last.text, last.message_type, last.sender, last.timestamp, COALESCE(unread.unread, 0) AS unread
       FROM last
       LEFT JOIN line_contacts c ON c.line_user_id = last.line_user_id
       LEFT JOIN unread ON unread.line_user_id = last.line_user_id
      ORDER BY last.timestamp DESC LIMIT $1`,
    [limit],
  )
  return result.rows.map((row) => ({
    lineUserId: row.line_user_id,
    displayName: row.display_name,
    pictureUrl: row.picture_url,
    lastMessage: { text: row.text || '', type: row.message_type || 'text', sender: row.sender === 'admin' ? 'admin' : 'customer', timestamp: numeric(row.timestamp) },
    unreadCount: numeric(row.unread),
  }))
}

/** Oldest first. `before` pages backwards through older messages. */
export async function listChatMessages(lineUserId, { before = 0, limit = 100 } = {}) {
  if (testAdapter) return testAdapter.listChatMessages(lineUserId, { before, limit })
  const result = await pool().query(
    `SELECT message_id, line_user_id, sender, text, timestamp, unsent, message_type, payload
       FROM line_messages WHERE line_user_id = $1 AND ($2::bigint = 0 OR timestamp < $2::bigint)
      ORDER BY timestamp DESC LIMIT $3`,
    [lineUserId, before, limit + 1],
  )
  const hasMore = result.rows.length > limit
  const messages = result.rows.slice(0, limit).reverse().map(asChatMessage)
  return { messages, hasMore }
}

/**
 * Marks a chat read up to `readAt`. Returns LINE's read token for the newest customer message this newly
 * marked read (null when nothing new was read), so LINE OA can be told too.
 */
export async function markChatRead(lineUserId, readAt = Date.now()) {
  if (testAdapter) return testAdapter.markChatRead(lineUserId, readAt)
  const result = await pool().query(
    `WITH previous AS (SELECT COALESCE((SELECT last_read_at FROM line_chat_reads WHERE line_user_id = $1), 0) AS at),
     saved AS (
       INSERT INTO line_chat_reads (line_user_id, last_read_at) VALUES ($1, $2)
       ON CONFLICT (line_user_id) DO UPDATE SET last_read_at = GREATEST(line_chat_reads.last_read_at, EXCLUDED.last_read_at)
     )
     SELECT m.mark_as_read_token AS token FROM line_messages m, previous p
      WHERE m.line_user_id = $1 AND m.sender = 'customer' AND m.mark_as_read_token IS NOT NULL
        AND m.timestamp > p.at AND m.timestamp <= $2
      ORDER BY m.timestamp DESC LIMIT 1`,
    [lineUserId, readAt],
  )
  return result.rows[0]?.token ?? null
}

export async function getLineContact(lineUserId) {
  if (testAdapter) return testAdapter.getLineContact(lineUserId)
  const result = await pool().query('SELECT line_user_id AS "lineUserId", display_name AS "displayName", picture_url AS "pictureUrl" FROM line_contacts WHERE line_user_id = $1', [lineUserId])
  return result.rows[0] ?? null
}

/** Customers with unread messages: one customer counts once, however many messages they sent. */
export async function countUnreadChatCustomers() {
  if (testAdapter) return testAdapter.countUnreadChatCustomers()
  const result = await pool().query(
    `SELECT COUNT(DISTINCT m.line_user_id)::int AS unread FROM line_messages m LEFT JOIN line_chat_reads r ON r.line_user_id = m.line_user_id
      WHERE m.sender <> 'admin' AND m.unsent = FALSE AND m.line_user_id <> '' AND m.timestamp > COALESCE(r.last_read_at, 0)`,
  )
  return numeric(result.rows[0]?.unread)
}

export async function savePushSubscription(subscription, userAgent = '') {
  if (testAdapter) return testAdapter.savePushSubscription(subscription, userAgent)
  const now = Date.now()
  await pool().query(
    `INSERT INTO push_subscriptions (endpoint,p256dh,auth,user_agent,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$5)
     ON CONFLICT (endpoint) DO UPDATE SET p256dh=EXCLUDED.p256dh, auth=EXCLUDED.auth, user_agent=EXCLUDED.user_agent, updated_at=EXCLUDED.updated_at`,
    [subscription.endpoint, subscription.keys.p256dh, subscription.keys.auth, String(userAgent).slice(0, 300), now],
  )
}

export async function deletePushSubscription(endpoint) {
  if (testAdapter) return testAdapter.deletePushSubscription(endpoint)
  await pool().query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint])
}

export async function listPushSubscriptions() {
  if (testAdapter) return testAdapter.listPushSubscriptions()
  const result = await pool().query('SELECT endpoint, p256dh, auth FROM push_subscriptions')
  return result.rows.map((row) => ({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }))
}

/** Returns the stored VAPID keys, storing `generated` first if none exist yet. */
export async function getOrCreateVapidKeys(generate) {
  if (testAdapter) return testAdapter.getOrCreateVapidKeys(generate)
  const db = pool()
  const existing = await db.query('SELECT public_key, private_key FROM push_vapid_keys WHERE id = $1', ['default'])
  if (existing.rows[0]) return { publicKey: existing.rows[0].public_key, privateKey: existing.rows[0].private_key }
  const keys = generate()
  await db.query('INSERT INTO push_vapid_keys (id,public_key,private_key,created_at) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING', ['default', keys.publicKey, keys.privateKey, Date.now()])
  const stored = await db.query('SELECT public_key, private_key FROM push_vapid_keys WHERE id = $1', ['default'])
  return { publicKey: stored.rows[0].public_key, privateKey: stored.rows[0].private_key }
}

function asProduct(row) {
  return {
    id: row.id,
    name: row.name,
    image: row.image || '',
    price: numeric(row.price),
    costRMB: row.cost_rmb == null ? null : numeric(row.cost_rmb),
    stock: numeric(row.stock),
    note: row.note || '',
    createdAt: numeric(row.created_at),
    updatedAt: numeric(row.updated_at),
  }
}

export async function listProducts() {
  if (testAdapter) return testAdapter.listProducts()
  const result = await pool().query('SELECT * FROM stock_products ORDER BY updated_at DESC')
  return result.rows.map(asProduct)
}

/** Creates the product, or updates it when `product.id` already exists. Returns the stored product. */
export async function saveProduct(product) {
  if (testAdapter) return testAdapter.saveProduct(product)
  const now = Date.now()
  const result = await pool().query(
    `INSERT INTO stock_products (id,name,image,price,cost_rmb,stock,note,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)
     ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, image=EXCLUDED.image, price=EXCLUDED.price, cost_rmb=EXCLUDED.cost_rmb,
       stock=EXCLUDED.stock, note=EXCLUDED.note, updated_at=EXCLUDED.updated_at
     RETURNING *`,
    [product.id, product.name, product.image, product.price, product.costRMB, product.stock, product.note, now],
  )
  return asProduct(result.rows[0])
}

export async function deleteProduct(id) {
  if (testAdapter) return testAdapter.deleteProduct(id)
  const result = await pool().query('DELETE FROM stock_products WHERE id = $1', [id])
  return (result.rowCount ?? 0) > 0
}
