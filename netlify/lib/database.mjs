import { randomUUID } from 'node:crypto'
import { getDatabase } from '@netlify/database'
import { allocateFifo, keepUnseenPayments, settleOrder, stepRank, usesLots } from './order-flow.mjs'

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
    flow: row.flow && typeof row.flow === 'object' ? row.flow : undefined,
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

function asOrderLine(line) {
  return {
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
    estCost: line.est_cost == null ? null : numeric(line.est_cost),
    productId: line.product_id || undefined,
    fulfillment: line.fulfillment === 'ready' ? 'ready' : 'preorder',
    images: resolveOrderLineImages({ sourceType: line.source_type, lineImages: line.line_images, sourceImages: line.source_images }),
    attributes: Array.isArray(line.attributes) ? line.attributes : [],
  }
}

const ORDER_COLUMNS = `id, sheet_id, sheet_row, day, line_name, line_user_id, customer_name,
            payment_status, shipping_status, exchange_rate, is_campaign, campaign_discount,
            gross_sales, total_sales, bank_total, deposit_total, profit_amount, profit_percent,
            quantity, source_type, updated_at, tracking_no, flow`

async function withLines(db, orderRows) {
  const ids = orderRows.map((row) => row.id)
  let linesByOrder = new Map()
  if (ids.length) {
    const linesResult = await db.query(
      `SELECT l.order_id, l.id, l.line_index, l.source_row, l.item_name, l.image_name,
              l.quantity, l.sale_price, l.bank_amount, l.deposit_amount, l.profit_amount,
              l.profit_percent, l.cost_rmb, l.cost_thb, l.est_cost, l.product_id, l.fulfillment, o.source_type,
              l.images AS line_images, r.images AS source_images, l.attributes
         FROM order_lines l
         JOIN orders o ON o.id = l.order_id
         LEFT JOIN master_rows r ON r.tab_id = l.source_tab_id AND r.row_number = l.source_row
        WHERE l.order_id = ANY($1::text[])
        ORDER BY l.order_id, l.line_index`,
      [ids],
    )
    linesByOrder = new Map(ids.map((id) => [id, []]))
    for (const line of linesResult.rows) linesByOrder.get(line.order_id)?.push(asOrderLine(line))
  }
  return orderRows.map((row) => asOrder(row, linesByOrder.get(row.id) || []))
}

export async function listOrdersPage(sheetId, offset = 0, limit = 120) {
  if (testAdapter) return testAdapter.listOrdersPage(sheetId, offset, limit)
  const db = pool()
  const countResult = await db.query('SELECT COUNT(*)::int AS total FROM orders WHERE sheet_id = $1', [sheetId])
  const total = Number(countResult.rows[0]?.total || 0)
  const orderResult = await db.query(
    `SELECT ${ORDER_COLUMNS}
       FROM orders WHERE sheet_id = $1
      ORDER BY sheet_row ASC, id ASC OFFSET $2 LIMIT $3`,
    [sheetId, offset, limit],
  )
  const orders = await withLines(db, orderResult.rows)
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

/** A cancelled order is final: it cannot be edited or reopened. */
export class OrderCancelledError extends Error {
  constructor() {
    super('This order was cancelled and can no longer be changed.')
    this.name = 'OrderCancelledError'
  }
}

const PRODUCT_ID = /^product-[\w-]{1,80}$/

export function cleanProductId(value) {
  return typeof value === 'string' && PRODUCT_ID.test(value) ? value : null
}

/** Units each lot-backed line needs, in line order, as [{ index, productId, qty }]. */
export function lotDemands(lines, flow) {
  return lines
    .map((line, index) => ({ index, productId: cleanProductId(line.productId), qty: Math.max(0, Math.round(Number(line.quantity) || 0)), line }))
    .filter(({ productId, qty, line }) => productId && qty > 0 && usesLots({ ...line, productId }, flow))
    .map(({ index, productId, qty }) => ({ index, productId, qty }))
}

/** Lots of a preorder that was bought and then cancelled, so its goods can be sold from stock. */
export function restockLotsFor(settled, now) {
  return settled.lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => line.fulfillment !== 'ready' && cleanProductId(line.productId) && line.quantity > 0 && line.costTHB !== null)
    .map(({ line, index }) => {
      const unitCost = Math.round((line.costTHB / line.quantity) * 100) / 100
      return {
        id: `lot-${randomUUID()}`, productId: line.productId, qtyIn: line.quantity, costRMB: line.costRMB ?? null, rate: settled.exchangeRate ?? null,
        costTHB: unitCost, chinaShip: 0, unitCost, salePrice: null, note: `คืนจากออเดอร์ที่ยกเลิก (รายการ ${index + 1})`, receivedAt: now,
      }
    })
}

export async function upsertOrder(sheetId, order, isUpdate = false, knownPaymentIds = undefined) {
  if (testAdapter) return testAdapter.upsertOrder(sheetId, order, isUpdate, knownPaymentIds)
  const db = pool()
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const sheetResult = await client.query('SELECT id, source_tab_id FROM app_sheets WHERE id = $1 AND is_active = TRUE', [sheetId])
    if (!sheetResult.rows.length) throw new Error('The selected app sheet does not exist.')
    const sheet = sheetResult.rows[0]
    const orderId = String(order.id || `app:${randomUUID()}`)
    const existingResult = await client.query('SELECT * FROM orders WHERE id = $1 AND sheet_id = $2 FOR UPDATE', [orderId, sheetId])
    const existing = existingResult.rows[0]
    if (existing?.flow?.cancelled) throw new OrderCancelledError()
    const flow = order.flow ? { ...keepUnseenPayments(existing?.flow, order.flow, knownPaymentIds) } : null
    if (flow && existing?.flow?.legacyStock) flow.legacyStock = true
    const now = Date.now()

    // Give back what this order took from stock, then take it again oldest lot first, so edits and cancels stay exact.
    const released = await client.query('DELETE FROM stock_moves WHERE order_id = $1 RETURNING lot_id, qty', [orderId])
    for (const move of released.rows) await client.query('UPDATE stock_lots SET qty_left = qty_left + $2 WHERE id = $1', [move.lot_id, move.qty])
    const lotCosts = new Map()
    const short = []
    const lotsByProduct = new Map()
    for (const demand of lotDemands(order.lines, flow)) {
      if (!lotsByProduct.has(demand.productId)) {
        const lots = await client.query('SELECT id, qty_left, unit_cost FROM stock_lots WHERE product_id = $1 AND qty_left > 0 ORDER BY received_at, created_at, id FOR UPDATE', [demand.productId])
        lotsByProduct.set(demand.productId, lots.rows.map((row) => ({ id: row.id, qtyLeft: numeric(row.qty_left), unitCost: numeric(row.unit_cost) })))
      }
      const lots = lotsByProduct.get(demand.productId)
      const { takes, short: missing } = allocateFifo(lots, demand.qty)
      if (missing > 0) {
        const product = await client.query('SELECT name FROM stock_products WHERE id = $1', [demand.productId])
        short.push({ id: demand.productId, name: product.rows[0]?.name ?? demand.productId, stock: lots.reduce((sum, lot) => sum + lot.qtyLeft, 0) })
        continue
      }
      let cost = 0
      for (const take of takes) {
        lots.find((lot) => lot.id === take.lotId).qtyLeft -= take.qty
        cost += take.qty * take.unitCost
        await client.query('UPDATE stock_lots SET qty_left = qty_left - $2 WHERE id = $1', [take.lotId, take.qty])
        await client.query(
          'INSERT INTO stock_moves (id, lot_id, product_id, order_id, line_index, qty, unit_cost, reason, at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [`move-${randomUUID()}`, take.lotId, demand.productId, orderId, demand.index, take.qty, take.unitCost, 'order', now],
        )
      }
      lotCosts.set(demand.index, Math.round(cost * 100) / 100)
    }
    if (short.length) throw new InsufficientStockError(short)

    let saved = flow ? settleOrder(order, flow, lotCosts) : order
    if (flow?.cancelled?.restockPreorder && stepRank(flow.step) >= stepRank('purchased') && !flow.restockedLotIds?.length) {
      const lots = restockLotsFor(saved, now)
      for (const lot of lots) await insertLot(client, lot, now)
      saved = { ...saved, flow: { ...saved.flow, restockedLotIds: lots.map((lot) => lot.id) } }
    }

    const sourceRow = existing?.sheet_row || (Number(order.sheetRow) > 0 ? Number(order.sheetRow) : null)
    let firstRow = sourceRow
    if (!firstRow) {
      const rowResult = await client.query('SELECT COALESCE(MAX(sheet_row), 1) + 1 AS next_row FROM orders WHERE sheet_id = $1', [sheetId])
      firstRow = Number(rowResult.rows[0]?.next_row || 2)
    }
    const sourceType = existing?.source_type === 'master' || existing?.source_type === 'override' ? 'override' : 'app'
    await client.query(
      `INSERT INTO orders (
        id, sheet_id, source_tab_id, source_key, source_type, sheet_row, day, line_name, line_user_id,
        customer_name, payment_status, shipping_status, exchange_rate, is_campaign, campaign_discount,
        gross_sales, total_sales, bank_total, deposit_total, profit_amount, profit_percent, quantity,
        sync_run_id, created_at, updated_at, tracking_no, flow
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27::jsonb)
      ON CONFLICT (id) DO UPDATE SET
        source_type=EXCLUDED.source_type, sheet_row=EXCLUDED.sheet_row, day=EXCLUDED.day,
        line_name=EXCLUDED.line_name, line_user_id=EXCLUDED.line_user_id, customer_name=EXCLUDED.customer_name,
        payment_status=EXCLUDED.payment_status, shipping_status=EXCLUDED.shipping_status,
        exchange_rate=EXCLUDED.exchange_rate, is_campaign=EXCLUDED.is_campaign,
        campaign_discount=EXCLUDED.campaign_discount, gross_sales=EXCLUDED.gross_sales,
        total_sales=EXCLUDED.total_sales, bank_total=EXCLUDED.bank_total, deposit_total=EXCLUDED.deposit_total,
        profit_amount=EXCLUDED.profit_amount, profit_percent=EXCLUDED.profit_percent,
        quantity=EXCLUDED.quantity, updated_at=EXCLUDED.updated_at, tracking_no=EXCLUDED.tracking_no, flow=EXCLUDED.flow`,
      [
        orderId, sheetId, existing?.source_tab_id ?? sheet.source_tab_id ?? null, existing?.source_key ?? null,
        sourceType, firstRow, String(saved.day ?? ''), String(saved.lineName ?? ''), saved.lineUserId ?? null,
        String(saved.customerName ?? ''), String(saved.paymentStatus ?? ''), String(saved.shippingStatus ?? ''),
        saved.exchangeRate ?? null, Boolean(saved.isCampaign), Number(saved.campaignDiscount) || 0,
        Number(saved.grossSales ?? saved.totalSales) || 0, Number(saved.totalSales) || 0,
        Number(saved.bankTotal) || 0, Number(saved.depositTotal) || 0, saved.profitAmount ?? null,
        saved.profitPercent ?? null, Number(saved.quantity) || 0, existing?.sync_run_id ?? null,
        existing?.created_at ?? now, now, String(saved.trackingNo ?? '').trim().slice(0, 120),
        saved.flow ? JSON.stringify(saved.flow) : (existing?.flow ? JSON.stringify(existing.flow) : null),
      ],
    )

    await client.query('DELETE FROM order_lines WHERE order_id = $1', [orderId])
    const rowNumbers = []
    for (let index = 0; index < saved.lines.length; index += 1) {
      const line = saved.lines[index]
      const rowNumber = Number(line.row) > 0 ? Number(line.row) : firstRow + index
      rowNumbers.push(rowNumber)
      await client.query(
        `INSERT INTO order_lines (
          id, order_id, line_index, source_tab_id, source_row, item_name, image_name,
          quantity, sale_price, bank_amount, deposit_amount, profit_amount, profit_percent,
          cost_rmb, cost_thb, images, attributes, product_id, fulfillment, est_cost
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17::jsonb,$18,$19,$20)`,
        [
          `${orderId}:${index}`, orderId, index, existing?.source_tab_id ?? sheet.source_tab_id ?? null,
          rowNumber, String(line.itemName ?? ''), line.imageName ?? null, Number(line.quantity) || 0,
          Number(line.salePrice) || 0, Number(line.bankAmount) || 0, Number(line.depositAmount) || 0,
          line.profitAmount ?? null, line.profitPercent ?? null, line.costRMB ?? null, line.costTHB ?? null,
          JSON.stringify(Array.isArray(line.images) ? line.images : []), JSON.stringify(Array.isArray(line.attributes) ? line.attributes : []),
          cleanProductId(line.productId), line.fulfillment === 'ready' ? 'ready' : 'preorder',
          line.estCost === null || line.estCost === undefined || line.estCost === '' ? null : Number(line.estCost) || 0,
        ],
      )
    }
    await client.query('COMMIT')
    return { orderId, rowNumbers, order: { ...saved, id: orderId, sheetRow: firstRow, lines: saved.lines.map((line, index) => ({ ...line, row: rowNumbers[index] })) } }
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
  const result = await pool().query('SELECT line_user_id AS "lineUserId", display_name AS "displayName", picture_url AS "pictureUrl", updated_at AS "updatedAt", address FROM line_contacts ORDER BY display_name')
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

function asLot(row) {
  return {
    id: row.id,
    productId: row.product_id,
    qtyIn: numeric(row.qty_in),
    qtyLeft: numeric(row.qty_left),
    costRMB: row.cost_rmb == null ? null : numeric(row.cost_rmb),
    rate: row.rate == null ? null : numeric(row.rate),
    costTHB: numeric(row.cost_thb),
    chinaShip: numeric(row.china_ship),
    unitCost: numeric(row.unit_cost),
    salePrice: row.sale_price == null ? null : numeric(row.sale_price),
    note: row.note || '',
    receivedAt: numeric(row.received_at),
    used: Boolean(row.used),
  }
}

function asProduct(row, lots = []) {
  return {
    id: row.id,
    name: row.name,
    image: row.image || '',
    note: row.note || '',
    isPreorder: Boolean(row.is_preorder),
    isReady: row.is_ready !== false,
    preorderPrice: row.preorder_price == null ? null : numeric(row.preorder_price),
    preorderEstCost: row.preorder_est_cost == null ? null : numeric(row.preorder_est_cost),
    price: numeric(row.price),
    stock: lots.reduce((sum, lot) => sum + lot.qtyLeft, 0),
    lots,
    createdAt: numeric(row.created_at),
    updatedAt: numeric(row.updated_at),
  }
}

const LOT_COLUMNS = `l.*, (l.qty_left <> l.qty_in OR EXISTS (SELECT 1 FROM stock_moves m WHERE m.lot_id = l.id)) AS used`

async function readProducts(db, id = null) {
  const products = await db.query(`SELECT * FROM stock_products ${id ? 'WHERE id = $1' : ''} ORDER BY updated_at DESC`, id ? [id] : [])
  const lots = await db.query(`SELECT ${LOT_COLUMNS} FROM stock_lots l ${id ? 'WHERE l.product_id = $1' : ''} ORDER BY l.received_at, l.created_at, l.id`, id ? [id] : [])
  const lotsByProduct = new Map()
  for (const row of lots.rows) {
    if (!lotsByProduct.has(row.product_id)) lotsByProduct.set(row.product_id, [])
    lotsByProduct.get(row.product_id).push(asLot(row))
  }
  return products.rows.map((row) => asProduct(row, lotsByProduct.get(row.id) ?? []))
}

export async function listProducts() {
  if (testAdapter) return testAdapter.listProducts()
  return readProducts(pool())
}

export async function getProduct(id) {
  if (testAdapter) return testAdapter.getProduct(id)
  return (await readProducts(pool(), id))[0] ?? null
}

/** Creates the product, or updates it when `product.id` already exists. Stock is changed only through lots. */
export async function saveProduct(product) {
  if (testAdapter) return testAdapter.saveProduct(product)
  const now = Date.now()
  await pool().query(
    `INSERT INTO stock_products (id,name,image,price,cost_rmb,stock,note,created_at,updated_at,is_preorder,is_ready,preorder_price,preorder_est_cost)
     VALUES ($1,$2,$3,$4,NULL,0,$5,$6,$6,$7,$8,$9,$10)
     ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, image=EXCLUDED.image, price=EXCLUDED.price, note=EXCLUDED.note,
       updated_at=EXCLUDED.updated_at, is_preorder=EXCLUDED.is_preorder, is_ready=EXCLUDED.is_ready,
       preorder_price=EXCLUDED.preorder_price, preorder_est_cost=EXCLUDED.preorder_est_cost`,
    [product.id, product.name, product.image, product.price, product.note, now, product.isPreorder, product.isReady, product.preorderPrice, product.preorderEstCost],
  )
  return getProduct(product.id)
}

export async function deleteProduct(id) {
  if (testAdapter) return testAdapter.deleteProduct(id)
  const result = await pool().query('DELETE FROM stock_products WHERE id = $1', [id])
  return (result.rowCount ?? 0) > 0
}

async function insertLot(client, lot, now) {
  await client.query(
    `INSERT INTO stock_lots (id,product_id,qty_in,qty_left,cost_rmb,rate,cost_thb,china_ship,unit_cost,sale_price,note,received_at,created_at)
     VALUES ($1,$2,$3,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [lot.id, lot.productId, lot.qtyIn, lot.costRMB, lot.rate, lot.costTHB, lot.chinaShip, lot.unitCost, lot.salePrice, lot.note, lot.receivedAt, now],
  )
}

/** Adds a lot of stock. Its sale price, when given, becomes the product's ready-to-ship price. Returns the product, or null if it does not exist. */
export async function addStockLot(lot) {
  if (testAdapter) return testAdapter.addStockLot(lot)
  const client = await pool().connect()
  try {
    await client.query('BEGIN')
    const now = Date.now()
    const product = await client.query('SELECT id FROM stock_products WHERE id = $1 FOR UPDATE', [lot.productId])
    if (!product.rows.length) { await client.query('ROLLBACK'); return null }
    await insertLot(client, lot, now)
    await client.query(
      'UPDATE stock_products SET is_ready = TRUE, price = COALESCE($2, price), updated_at = $3 WHERE id = $1',
      [lot.productId, lot.salePrice, now],
    )
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
  return getProduct(lot.productId)
}

/** Deletes a lot nothing has taken from yet. Returns the product, 'in_use', or null when the lot does not exist. */
export async function deleteStockLot(lotId) {
  if (testAdapter) return testAdapter.deleteStockLot(lotId)
  const db = pool()
  const lot = await db.query(`SELECT ${LOT_COLUMNS} FROM stock_lots l WHERE l.id = $1`, [lotId])
  if (!lot.rows[0]) return null
  if (lot.rows[0].used) return 'in_use'
  await db.query('DELETE FROM stock_lots WHERE id = $1', [lotId])
  return getProduct(lot.rows[0].product_id)
}

/** Takes units out of stock without an order (damaged, lost, miscounted), oldest lot first. */
export async function removeStock(productId, qty, reason) {
  if (testAdapter) return testAdapter.removeStock(productId, qty, reason)
  const client = await pool().connect()
  try {
    await client.query('BEGIN')
    const now = Date.now()
    const lots = await client.query('SELECT id, qty_left, unit_cost FROM stock_lots WHERE product_id = $1 AND qty_left > 0 ORDER BY received_at, created_at, id FOR UPDATE', [productId])
    const available = lots.rows.map((row) => ({ id: row.id, qtyLeft: numeric(row.qty_left), unitCost: numeric(row.unit_cost) }))
    const { takes, short } = allocateFifo(available, qty)
    if (short > 0) {
      const product = await client.query('SELECT name FROM stock_products WHERE id = $1', [productId])
      throw new InsufficientStockError([{ id: productId, name: product.rows[0]?.name ?? productId, stock: available.reduce((sum, lot) => sum + lot.qtyLeft, 0) }])
    }
    for (const take of takes) {
      await client.query('UPDATE stock_lots SET qty_left = qty_left - $2 WHERE id = $1', [take.lotId, take.qty])
      await client.query(
        'INSERT INTO stock_moves (id, lot_id, product_id, order_id, line_index, qty, unit_cost, reason, at) VALUES ($1,$2,$3,NULL,NULL,$4,$5,$6,$7)',
        [`move-${randomUUID()}`, take.lotId, productId, take.qty, take.unitCost, reason, now],
      )
    }
    await client.query('UPDATE stock_products SET updated_at = $2 WHERE id = $1', [productId, now])
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
  return getProduct(productId)
}

/** Remembers a customer's latest delivery address, for their next order. */
export async function saveContactAddress(lineUserId, address) {
  if (testAdapter) return testAdapter.saveContactAddress(lineUserId, address)
  await pool().query(
    `INSERT INTO line_contacts (line_user_id, display_name, picture_url, updated_at, address) VALUES ($1, '', '', $2, $3::jsonb)
     ON CONFLICT (line_user_id) DO UPDATE SET address = EXCLUDED.address`,
    [lineUserId, Date.now(), JSON.stringify(address)],
  )
}

/** A customer's orders that use the step flow and are still open, as [{ sheetId, order }], oldest first. */
export async function listOpenFlowOrdersForCustomer(lineUserId) {
  if (testAdapter) return testAdapter.listOpenFlowOrdersForCustomer(lineUserId)
  const db = pool()
  const result = await db.query(
    `SELECT ${ORDER_COLUMNS}
       FROM orders o
      WHERE o.sheet_id IN (SELECT id FROM app_sheets WHERE is_active = TRUE)
        AND o.line_user_id = $1 AND o.flow ? 'step' AND o.flow->>'step' <> 'closed'
        AND COALESCE(jsonb_typeof(o.flow->'cancelled'), 'null') = 'null'
      ORDER BY o.created_at ASC LIMIT 50`,
    [lineUserId],
  )
  const orders = await withLines(db, result.rows)
  return orders.map((order, index) => ({ sheetId: result.rows[index].sheet_id, order }))
}

/** Remembers a slip's bank reference. Returns false when that slip was already used. */
export async function claimSlip({ transRef, messageId, lineUserId, amount, orderId }) {
  if (testAdapter) return testAdapter.claimSlip({ transRef, messageId, lineUserId, amount, orderId })
  const result = await pool().query(
    `INSERT INTO slip_checks (trans_ref, message_id, line_user_id, amount, order_id, checked_at)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (trans_ref) DO NOTHING`,
    [transRef, messageId, lineUserId, amount, orderId ?? null, Date.now()],
  )
  return (result.rowCount ?? 0) > 0
}

/** Stores the slip check result on the chat message, so the chat shows it. */
export async function setLineMessageSlip(messageId, slip) {
  if (testAdapter) return testAdapter.setLineMessageSlip(messageId, slip)
  await pool().query(
    `UPDATE line_messages SET payload = COALESCE(payload, '{}'::jsonb) || jsonb_build_object('slip', $2::jsonb) WHERE message_id = $1`,
    [messageId, JSON.stringify(slip)],
  )
}

/** Shipped Thailand Post parcels not yet delivered: [{ sheetId, orderId, barcode, balance }]. */
export async function listParcelsToTrack() {
  if (testAdapter) return testAdapter.listParcelsToTrack()
  const result = await pool().query(
    `SELECT o.sheet_id, o.id, o.tracking_no, o.deposit_total
       FROM orders o LEFT JOIN parcel_tracking t ON t.barcode = UPPER(o.tracking_no)
      WHERE o.flow->>'step' = 'shipped' AND o.flow->>'shipMethod' IN ('ems', 'registered')
        AND o.tracking_no <> '' AND COALESCE(t.delivered, FALSE) = FALSE
      ORDER BY o.updated_at DESC LIMIT 300`,
  )
  return result.rows.map((row) => ({ sheetId: row.sheet_id, orderId: row.id, barcode: String(row.tracking_no).trim().toUpperCase(), balance: numeric(row.deposit_total) }))
}

export async function getParcelTracking(barcode) {
  if (testAdapter) return testAdapter.getParcelTracking(barcode)
  const result = await pool().query('SELECT * FROM parcel_tracking WHERE barcode = $1', [barcode])
  const row = result.rows[0]
  return row ? { barcode: row.barcode, status: row.status, description: row.description, location: row.location, eventAt: row.event_at, delivered: Boolean(row.delivered), events: Array.isArray(row.events) ? row.events : [], checkedAt: numeric(row.checked_at) } : null
}

export async function saveParcelTracking(parcel) {
  if (testAdapter) return testAdapter.saveParcelTracking(parcel)
  await pool().query(
    `INSERT INTO parcel_tracking (barcode, status, description, location, event_at, delivered, events, checked_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
     ON CONFLICT (barcode) DO UPDATE SET status=EXCLUDED.status, description=EXCLUDED.description, location=EXCLUDED.location,
       event_at=EXCLUDED.event_at, delivered=EXCLUDED.delivered, events=EXCLUDED.events, checked_at=EXCLUDED.checked_at`,
    [parcel.barcode, parcel.status, parcel.description, parcel.location, parcel.eventAt, parcel.delivered, JSON.stringify(parcel.events), parcel.checkedAt],
  )
}

/** Closes a shipped order once its parcel is delivered, unless money is still owed. Returns true when it closed. */
export async function closeDeliveredOrder(orderId) {
  if (testAdapter) return testAdapter.closeDeliveredOrder(orderId)
  const result = await pool().query(
    `UPDATE orders SET flow = jsonb_set(flow, '{step}', '"closed"'), shipping_status = 'ปิดออเดอร์', updated_at = $2
      WHERE id = $1 AND flow->>'step' = 'shipped' AND deposit_total <= 0
        AND COALESCE(jsonb_typeof(flow->'cancelled'), 'null') = 'null'`,
    [orderId, Date.now()],
  )
  return (result.rowCount ?? 0) > 0
}

export async function readSocialSetting(id) {
  if (testAdapter) return testAdapter.readSocialSetting(id)
  const result = await pool().query('SELECT value FROM social_settings WHERE id = $1', [id])
  return result.rows[0]?.value ?? null
}

export async function writeSocialSetting(id, value) {
  if (testAdapter) return testAdapter.writeSocialSetting(id, value)
  await pool().query(
    `INSERT INTO social_settings (id, value, updated_at) VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (id) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
    [id, JSON.stringify(value), Date.now()],
  )
}

export async function deleteSocialSetting(id) {
  if (testAdapter) return testAdapter.deleteSocialSetting(id)
  await pool().query('DELETE FROM social_settings WHERE id = $1', [id])
}

export async function listXThreads(instagramIds) {
  if (testAdapter) return testAdapter.listXThreads(instagramIds)
  if (!instagramIds.length) return []
  const result = await pool().query('SELECT instagram_id, parts, done FROM x_threads WHERE instagram_id = ANY($1::text[])', [instagramIds])
  return result.rows.map((row) => ({ instagramId: row.instagram_id, parts: row.parts, done: row.done }))
}

/** Saves an Instagram post with its photos. Older posts beyond `keep` are dropped, except those still waiting to go on X. */
export async function saveInstagramPost({ id, code, images, ...post }, keep = 12) {
  if (testAdapter) return testAdapter.saveInstagramPost({ id, code, images, ...post }, keep)
  const client = await pool().connect()
  try {
    await client.query('BEGIN')
    await client.query('DELETE FROM instagram_posts WHERE id = $1 OR code = $2', [id, code])
    await client.query('INSERT INTO instagram_posts (id, code, post, saved_at) VALUES ($1, $2, $3::jsonb, $4)', [id, code, JSON.stringify({ ...post, imageIds: images.map((image) => image.id) }), Date.now()])
    for (const image of images) await client.query('INSERT INTO instagram_photos (id, post_id, type, data) VALUES ($1, $2, $3, $4)', [image.id, id, image.type, image.data])
    await client.query(
      `DELETE FROM instagram_posts WHERE id NOT IN (SELECT id FROM instagram_posts ORDER BY saved_at DESC LIMIT $1)
       AND id NOT IN (SELECT instagram_id FROM x_threads WHERE NOT done)`, [keep])
    await client.query('COMMIT')
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

/** Saved Instagram posts, last saved first. */
export async function listSavedInstagramPosts() {
  if (testAdapter) return testAdapter.listSavedInstagramPosts()
  const result = await pool().query('SELECT id, code, post FROM instagram_posts ORDER BY saved_at DESC')
  return result.rows.map((row) => ({ ...row.post, id: row.id, code: row.code }))
}

export async function deleteInstagramPost(id) {
  if (testAdapter) return testAdapter.deleteInstagramPost(id)
  await pool().query('DELETE FROM instagram_posts WHERE id = $1', [id])
}

export async function readInstagramPhoto(id) {
  if (testAdapter) return testAdapter.readInstagramPhoto(id)
  const result = await pool().query('SELECT type, data FROM instagram_photos WHERE id = $1', [id])
  return result.rows[0] ?? null
}

/** Threads that are not on X yet, oldest first. */
export async function listWaitingXThreads() {
  if (testAdapter) return testAdapter.listWaitingXThreads()
  const result = await pool().query('SELECT instagram_id, parts, done FROM x_threads WHERE NOT done ORDER BY updated_at')
  return result.rows.map((row) => ({ instagramId: row.instagram_id, parts: row.parts, done: row.done }))
}

/** Stores a new thread plan. False when this Instagram post already has one. */
export async function createXThread(instagramId, parts) {
  if (testAdapter) return testAdapter.createXThread(instagramId, parts)
  const result = await pool().query(
    'INSERT INTO x_threads (instagram_id, parts, updated_at) VALUES ($1, $2::jsonb, $3) ON CONFLICT (instagram_id) DO NOTHING RETURNING instagram_id',
    [instagramId, JSON.stringify(parts), Date.now()],
  )
  return result.rows.length > 0
}

export async function saveXThread(instagramId, parts, done) {
  if (testAdapter) return testAdapter.saveXThread(instagramId, parts, done)
  await pool().query('UPDATE x_threads SET parts = $2::jsonb, done = $3, updated_at = $4 WHERE instagram_id = $1', [instagramId, JSON.stringify(parts), done, Date.now()])
}

/** Takes the thread for one step, so two open tabs cannot post the same part. */
export async function lockXThread(instagramId, milliseconds) {
  if (testAdapter) return testAdapter.lockXThread(instagramId, milliseconds)
  const now = Date.now()
  const result = await pool().query('UPDATE x_threads SET locked_until = $2 WHERE instagram_id = $1 AND locked_until < $3 RETURNING instagram_id', [instagramId, now + milliseconds, now])
  return result.rows.length > 0
}

export async function unlockXThread(instagramId) {
  if (testAdapter) return testAdapter.unlockXThread(instagramId)
  await pool().query('UPDATE x_threads SET locked_until = 0 WHERE instagram_id = $1', [instagramId])
}

/** Forgets a thread, unless a step is running right now. */
export async function deleteXThread(instagramId) {
  if (testAdapter) return testAdapter.deleteXThread(instagramId)
  const result = await pool().query('DELETE FROM x_threads WHERE instagram_id = $1 AND locked_until < $2 RETURNING instagram_id', [instagramId, Date.now()])
  return result.rows.length > 0
}
