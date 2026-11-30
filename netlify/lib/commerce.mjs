import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { getDatabasePool } from './database.mjs'

const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

// Public order codes look like SS-7K3M-9QX2: 8 Crockford base32 characters (40 random bits),
// grouped for readability. The same format is generated in SQL for admin orders.
export function makePublicOrderCode(random = randomBytes(5)) {
  let bits = BigInt(`0x${Buffer.from(random).toString('hex')}`)
  let body = ''
  for (let index = 0; index < 8; index += 1) {
    body = CODE_ALPHABET[Number(bits & 31n)] + body
    bits >>= 5n
  }
  return `SS-${body.slice(0, 4)}-${body.slice(4)}`
}

// Accepts "ss 7k3m 9qx2", "SS7K3M9QX2", or mistyped O/I/L, and returns SS-7K3M-9QX2.
export function normalizeOrderCode(value) {
  const compact = String(value ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^SS/, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V')
  if (compact.length !== 8) return ''
  return `SS-${compact.slice(0, 4)}-${compact.slice(4)}`
}

export function safeTrackingSummary(row, events = []) {
  if (!row) return null
  return {
    orderCode: row.order_code,
    orderStatus: row.order_status,
    paymentStatus: row.payment_status,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    itemCount: Number(row.item_count ?? 0),
    shippingProvider: row.shipping_provider || '',
    trackingNumber: row.tracking_number || '',
    trackingEvents: events.map((event) => ({
      provider: event.provider,
      status: event.status_text,
      location: event.location,
      eventAt: Number(event.event_at),
    })),
  }
}

function cleanText(value, max = 500) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function auditActor(user) {
  return { actorId: user?.id && user.id !== 'legacy' ? user.id : null, actorLabel: user?.displayName || user?.email || 'system' }
}

export async function writeAudit({ user, action, entityType, entityId, beforeData = null, afterData = null }) {
  const { actorId, actorLabel } = auditActor(user)
  await getDatabasePool().query(
    `INSERT INTO audit_logs (id, actor_id, actor_label, action, entity_type, entity_id, before_data, after_data, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9)`,
    [randomUUID(), actorId, actorLabel, action, entityType, entityId, beforeData ? JSON.stringify(beforeData) : null, afterData ? JSON.stringify(afterData) : null, Date.now()],
  )
}

export async function listStorefrontCatalog() {
  const db = getDatabasePool()
  const [categoriesResult, productsResult] = await Promise.all([
    db.query(`SELECT id, name, slug, description, parent_id AS "parentId", display_order AS "displayOrder"
                FROM product_categories WHERE is_active = TRUE ORDER BY display_order, name`),
    db.query(`SELECT p.id, p.sku, p.name, p.description, p.category_id AS "categoryId", c.name AS "categoryName",
                     p.price::float8 AS price, p.stock_quantity AS "stockQuantity", p.image_url AS "imageUrl", p.attributes
                FROM products p LEFT JOIN product_categories c ON c.id = p.category_id
               WHERE p.is_active = TRUE AND (p.stock_quantity IS NULL OR p.stock_quantity > 0)
               ORDER BY c.display_order NULLS LAST, p.name`),
  ])
  return { categories: categoriesResult.rows, products: productsResult.rows }
}

export async function listAdminCatalog() {
  const db = getDatabasePool()
  const [categoriesResult, productsResult] = await Promise.all([
    db.query(`SELECT id, name, slug, description, parent_id AS "parentId", display_order AS "displayOrder", is_active AS "isActive"
                FROM product_categories ORDER BY display_order, name`),
    db.query(`SELECT p.id, p.sku, p.name, p.description, p.category_id AS "categoryId", c.name AS "categoryName",
                     p.price::float8 AS price, p.stock_quantity AS "stockQuantity", p.image_url AS "imageUrl", p.attributes, p.is_active AS "isActive"
                FROM products p LEFT JOIN product_categories c ON c.id = p.category_id ORDER BY p.updated_at DESC`),
  ])
  return { categories: categoriesResult.rows, products: productsResult.rows }
}

export async function saveCategory(user, input) {
  const db = getDatabasePool()
  const name = cleanText(input.name, 120)
  const slug = cleanText(input.slug || name.toLowerCase().replace(/[^a-z0-9ก-๙]+/g, '-').replace(/^-|-$/g, ''), 140)
  if (!name || !slug) throw new Error('กรุณาใส่ชื่อหมวดหมู่ (required)')
  const id = input.id || randomUUID()
  const before = input.id ? (await db.query('SELECT * FROM product_categories WHERE id=$1', [id])).rows[0] ?? null : null
  const now = Date.now()
  const result = await db.query(
    `INSERT INTO product_categories (id,name,slug,description,parent_id,display_order,is_active,created_at,updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8)
     ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, slug=EXCLUDED.slug, description=EXCLUDED.description,
       parent_id=EXCLUDED.parent_id, display_order=EXCLUDED.display_order, is_active=EXCLUDED.is_active, updated_at=EXCLUDED.updated_at
     RETURNING id,name,slug,description,parent_id AS "parentId",display_order AS "displayOrder",is_active AS "isActive"`,
    [id, name, slug, cleanText(input.description, 1000), input.parentId || null, Number(input.displayOrder) || 0, input.isActive !== false, now],
  )
  await writeAudit({ user, action: before ? 'update' : 'create', entityType: 'product_category', entityId: id, beforeData: before, afterData: result.rows[0] })
  return result.rows[0]
}

export async function saveProduct(user, input) {
  const db = getDatabasePool()
  const sku = cleanText(input.sku, 80).toUpperCase()
  const name = cleanText(input.name, 180)
  const price = Number(input.price)
  const stock = input.stockQuantity === '' || input.stockQuantity == null ? null : Number(input.stockQuantity)
  if (!sku || !name || !Number.isFinite(price) || price < 0 || (stock != null && (!Number.isInteger(stock) || stock < 0))) throw new Error('กรุณาใส่ SKU ชื่อสินค้า ราคาที่ไม่ติดลบ และสต็อกเป็นจำนวนเต็ม (required)')
  const id = input.id || randomUUID()
  const before = input.id ? (await db.query('SELECT * FROM products WHERE id=$1', [id])).rows[0] ?? null : null
  const now = Date.now()
  const result = await db.query(
    `INSERT INTO products (id,sku,name,description,category_id,price,stock_quantity,image_url,attributes,is_active,created_by,updated_by,created_at,updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$11,$12,$12)
     ON CONFLICT (id) DO UPDATE SET sku=EXCLUDED.sku, name=EXCLUDED.name, description=EXCLUDED.description,
       category_id=EXCLUDED.category_id, price=EXCLUDED.price, stock_quantity=EXCLUDED.stock_quantity, image_url=EXCLUDED.image_url,
       attributes=EXCLUDED.attributes, is_active=EXCLUDED.is_active, updated_by=EXCLUDED.updated_by, updated_at=EXCLUDED.updated_at
     RETURNING id,sku,name,description,category_id AS "categoryId",price::float8 AS price,stock_quantity AS "stockQuantity",image_url AS "imageUrl",attributes,is_active AS "isActive"`,
    [id, sku, name, cleanText(input.description, 4000), input.categoryId || null, price, stock, cleanText(input.imageUrl, 1000), JSON.stringify(Array.isArray(input.attributes) ? input.attributes.slice(0, 30) : []), input.isActive !== false, user.id === 'legacy' ? null : user.id, now],
  )
  await writeAudit({ user, action: before ? 'update' : 'create', entityType: 'product', entityId: id, beforeData: before, afterData: result.rows[0] })
  return result.rows[0]
}

function parseSlipDataUrl(value) {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(value ?? ''))
  if (!match) throw new OrderInputError('กรุณาแนบสลิปเป็นไฟล์ PNG, JPG หรือ WebP')
  const bytes = Buffer.from(match[2], 'base64')
  if (bytes.length > 5 * 1024 * 1024) throw new OrderInputError('ไฟล์สลิปต้องมีขนาดไม่เกิน 5 MB')
  if (!bytes.length) throw new OrderInputError('ไฟล์สลิปว่างเปล่า กรุณาแนบใหม่')
  return { mimeType: match[1], bytes, extension: match[1].split('/')[1].replace('jpeg', 'jpg') }
}

function slipStore() {
  return import('@netlify/blobs').then(({ getStore }) => getStore({ name: 'sweetie-store-private', consistency: 'strong' }))
}

export class DuplicateSlipError extends Error {}
// Problems with what the customer sent: shown to them as-is with HTTP 400.
export class OrderInputError extends Error {}

async function uniqueOrderCode(client) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const code = makePublicOrderCode()
    const clash = await client.query('SELECT 1 FROM store_orders WHERE order_code=$1 UNION ALL SELECT 1 FROM orders WHERE order_code=$1 LIMIT 1', [code])
    if (!clash.rows.length) return code
  }
  throw new Error('สร้างเลขออเดอร์ไม่สำเร็จ กรุณาลองใหม่')
}

export async function createCustomerOrder(input, { ip = '' } = {}) {
  const name = cleanText(input.customerName, 120)
  const phone = cleanText(input.customerPhone, 40)
  const email = cleanText(input.customerEmail, 180)
  const address = cleanText(input.shippingAddress, 1500)
  if (!name || !phone || !address) throw new OrderInputError('กรุณากรอกชื่อ เบอร์โทร และที่อยู่จัดส่งให้ครบ')
  if (!/^[0-9+\-\s()]{9,20}$/.test(phone)) throw new OrderInputError('เบอร์โทรไม่ถูกต้อง')
  if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > 30) throw new OrderInputError('กรุณาเลือกสินค้าอย่างน้อย 1 รายการ (สูงสุด 30 รายการ)')
  const slip = parseSlipDataUrl(input.slipDataUrl)
  const slipTransRef = cleanText(input.slipTransRef, 64).replace(/[^0-9A-Za-z]/g, '')
  const slipSendingBank = cleanText(input.slipSendingBank, 8).replace(/\D/g, '')
  const slipAmount = Number.isFinite(Number(input.slipAmount)) && Number(input.slipAmount) > 0 ? Math.round(Number(input.slipAmount) * 100) / 100 : null
  const db = getDatabasePool()
  const ipHash = createHash('sha256').update(`${process.env.IP_HASH_SALT || 'sweetie-public-order'}:${ip}`).digest('hex')
  const recent = await db.query('SELECT COUNT(*)::int AS count FROM public_order_submissions WHERE ip_hash=$1 AND created_at>$2', [ipHash, Date.now() - 60 * 60 * 1000])
  if (Number(recent.rows[0]?.count ?? 0) >= 10) throw new OrderInputError('ส่งคำสั่งซื้อบ่อยเกินไป กรุณาลองใหม่ภายหลัง')
  if (slipTransRef) {
    const reused = await db.query('SELECT order_code FROM store_orders WHERE slip_trans_ref=$1 LIMIT 1', [slipTransRef])
    if (reused.rows.length) throw new DuplicateSlipError('สลิปนี้ถูกใช้กับออเดอร์อื่นแล้ว กรุณาแนบสลิปใหม่')
  }
  const client = await db.connect()
  const id = randomUUID()
  const now = Date.now()
  try {
    await client.query('BEGIN')
    const orderCode = await uniqueOrderCode(client)
    const productIds = [...new Set(input.lines.map((line) => cleanText(line.productId, 80)).filter(Boolean))]
    const productsResult = await client.query(
      `SELECT id,sku,name,price::float8 AS price,stock_quantity AS "stockQuantity",is_active AS "isActive"
         FROM products WHERE id = ANY($1::text[]) FOR UPDATE`,
      [productIds],
    )
    const products = new Map(productsResult.rows.map((product) => [product.id, product]))
    const quantities = new Map()
    const lines = input.lines.map((line) => {
      const product = products.get(cleanText(line.productId, 80))
      const quantity = Number(line.quantity)
      if (!product || !product.isActive || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw new OrderInputError('มีสินค้าบางรายการไม่พร้อมขายแล้ว กรุณารีเฟรชหน้าแล้วตรวจตะกร้าอีกครั้ง')
      quantities.set(product.id, (quantities.get(product.id) ?? 0) + quantity)
      if (product.stockQuantity != null && quantities.get(product.id) > Number(product.stockQuantity)) throw new OrderInputError(`${product.name} เหลือไม่พอ (คงเหลือ ${product.stockQuantity} ชิ้น)`)
      return { product, quantity, lineTotal: Number(product.price) * quantity }
    })
    const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0)
    // Shipping is set by the shop, never trusted from the browser.
    const shippingFee = Math.max(0, Number(process.env.STORE_SHIPPING_FEE) || 0)
    const total = subtotal + shippingFee
    const ocrText = cleanText(input.slipOcrText, 12000)
    const ocrConfidence = Number.isFinite(Number(input.slipOcrConfidence)) ? Math.min(100, Math.max(0, Number(input.slipOcrConfidence))) : null
    const slipAssetKey = `payment-slips/${id}.${slip.extension}`
    await (await slipStore()).set(slipAssetKey, slip.bytes, { metadata: { mimeType: slip.mimeType, orderCode } })
    await client.query(
      `INSERT INTO store_orders (id,order_code,customer_name,customer_phone,customer_email,shipping_address,subtotal,shipping_fee,total,slip_asset_key,slip_mime_type,slip_ocr_text,slip_ocr_confidence,slip_trans_ref,slip_sending_bank,slip_amount,created_at,updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17)`,
      [id, orderCode, name, phone, email, address, subtotal, shippingFee, total, slipAssetKey, slip.mimeType, ocrText, ocrConfidence, slipTransRef, slipSendingBank, slipAmount, now],
    )
    for (const { product, quantity, lineTotal } of lines) {
      await client.query(
        `INSERT INTO store_order_lines (id,order_id,product_id,sku_snapshot,product_name_snapshot,unit_price,quantity,line_total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [randomUUID(), id, product.id, product.sku, product.name, product.price, quantity, lineTotal],
      )
      if (product.stockQuantity != null) await client.query('UPDATE products SET stock_quantity=stock_quantity-$1,updated_at=$2 WHERE id=$3', [quantity, now, product.id])
    }
    await client.query('INSERT INTO public_order_submissions (id,ip_hash,created_at) VALUES ($1,$2,$3)', [randomUUID(), ipHash, now])
    await client.query(
      `INSERT INTO audit_logs (id,actor_id,actor_label,action,entity_type,entity_id,before_data,after_data,created_at)
       VALUES ($1,NULL,$2,'customer_checkout','store_order',$3,NULL,$4::jsonb,$5)`,
      [randomUUID(), `ลูกค้า: ${name}`, id, JSON.stringify({ orderCode, total, slipTransRef, slipAmount }), now],
    )
    await client.query('COMMIT')
    return { orderCode, orderStatus: 'pending_review', paymentStatus: 'pending_review', total, amountMatches: slipAmount == null ? null : Math.abs(slipAmount - total) < 0.01 }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    if (error?.code === '23505' && String(error.constraint || '').includes('slip_trans_ref')) throw new DuplicateSlipError('สลิปนี้ถูกใช้กับออเดอร์อื่นแล้ว กรุณาแนบสลิปใหม่')
    throw error
  } finally {
    client.release()
  }
}

const ADMIN_PAYMENT_LABELS = { 'ยังไม่ได้ชำระ': 'unpaid', 'มัดจำ': 'deposit', 'จ่ายเต็ม': 'confirmed' }
const ADMIN_SHIPPING_LABELS = { 'ยังไม่ได้สั่ง': 'confirmed', 'สั่งแล้ว': 'ordered_from_supplier', 'รอเข้าไทย': 'inbound_to_thailand', 'ส่งแล้ว': 'shipped' }

export async function findPublicOrder(orderCode) {
  const db = getDatabasePool()
  const normalized = normalizeOrderCode(orderCode)
  if (!normalized) return null
  const orderResult = await db.query(
    `SELECT o.id,o.order_code,o.order_status,o.payment_status,o.created_at,o.updated_at,o.shipping_provider,o.tracking_number,
            COALESCE(SUM(l.quantity),0)::int AS item_count
       FROM store_orders o LEFT JOIN store_order_lines l ON l.order_id=o.id
      WHERE o.order_code=$1 GROUP BY o.id`,
    [normalized],
  )
  const row = orderResult.rows[0]
  if (row) {
    const events = row.tracking_number
      ? (await db.query('SELECT provider,status_text,location,event_at FROM shipping_tracking_events WHERE order_id=$1 ORDER BY event_at DESC LIMIT 20', [row.id])).rows
      : []
    return { ...safeTrackingSummary(row, events), source: 'store' }
  }
  // Orders entered by admins (LINE/pre-order flow) share the same public code format.
  const adminResult = await db.query(
    `SELECT o.order_code,o.payment_status,o.shipping_status,o.created_at,o.updated_at,o.shipping_provider,o.tracking_number,o.quantity
       FROM orders o WHERE o.order_code=$1 LIMIT 1`,
    [normalized],
  )
  const admin = adminResult.rows[0]
  if (!admin) return null
  return {
    orderCode: admin.order_code,
    orderStatus: ADMIN_SHIPPING_LABELS[admin.shipping_status] || 'confirmed',
    paymentStatus: ADMIN_PAYMENT_LABELS[admin.payment_status] || 'unpaid',
    createdAt: Number(admin.created_at),
    updatedAt: Number(admin.updated_at),
    itemCount: Number(admin.quantity) || 0,
    shippingProvider: admin.shipping_provider || (admin.tracking_number ? 'Thailand Post' : ''),
    trackingNumber: admin.tracking_number || '',
    trackingEvents: [],
    source: 'admin',
  }
}

export async function listStoreOrders({ state = '', limit = 100 } = {}) {
  const safeLimit = Math.max(1, Math.min(250, Number(limit) || 100))
  const values = []
  let where = ''
  if (state) { values.push(state); where = 'WHERE o.order_status=$1' }
  values.push(safeLimit)
  const result = await getDatabasePool().query(
    `SELECT o.id,o.order_code AS "orderCode",o.customer_name AS "customerName",o.customer_phone AS "customerPhone",
            o.customer_email AS "customerEmail",o.shipping_address AS "shippingAddress",o.subtotal::float8 AS subtotal,
            o.shipping_fee::float8 AS "shippingFee",o.total::float8 AS total,o.order_status AS "orderStatus",
            o.payment_status AS "paymentStatus",o.shipping_provider AS "shippingProvider",o.tracking_number AS "trackingNumber",
            o.slip_mime_type AS "slipMimeType",o.slip_ocr_text AS "slipOcrText",
            o.slip_ocr_confidence::float8 AS "slipOcrConfidence",o.slip_review_note AS "slipReviewNote",
            o.slip_trans_ref AS "slipTransRef",o.slip_sending_bank AS "slipSendingBank",o.slip_amount::float8 AS "slipAmount",
            o.created_at AS "createdAt",o.reviewed_at AS "reviewedAt",r.display_name AS "reviewedBy",
            COALESCE(json_agg(json_build_object('sku',l.sku_snapshot,'name',l.product_name_snapshot,'quantity',l.quantity,'unitPrice',l.unit_price,'lineTotal',l.line_total)) FILTER (WHERE l.id IS NOT NULL),'[]') AS lines
       FROM store_orders o LEFT JOIN store_order_lines l ON l.order_id=o.id LEFT JOIN admin_users r ON r.id=o.reviewed_by ${where}
      GROUP BY o.id,r.display_name ORDER BY o.created_at DESC LIMIT $${values.length}`,
    values,
  )
  return result.rows
}

async function restoreStock(client, orderId, now) {
  const lines = await client.query('SELECT product_id,quantity FROM store_order_lines WHERE order_id=$1 AND product_id IS NOT NULL', [orderId])
  for (const line of lines.rows) {
    await client.query('UPDATE products SET stock_quantity=stock_quantity+$1,updated_at=$2 WHERE id=$3 AND stock_quantity IS NOT NULL', [line.quantity, now, line.product_id])
  }
}

export async function reviewStoreOrder(user, orderId, input) {
  const decision = input.decision
  if (!['confirm', 'reject'].includes(decision)) throw new Error('คำสั่งตรวจสลิปไม่ถูกต้อง')
  const db = getDatabasePool()
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const before = (await client.query('SELECT * FROM store_orders WHERE id=$1 FOR UPDATE', [orderId])).rows[0]
    if (!before) throw new Error('ไม่พบออเดอร์นี้')
    if (before.order_status !== 'pending_review') throw new Error('ออเดอร์นี้ถูกตรวจไปแล้ว กรุณารีเฟรช')
    const note = cleanText(input.note, 1000)
    const now = Date.now()
    const status = decision === 'confirm' ? 'confirmed' : 'rejected'
    const result = await client.query(
      `UPDATE store_orders SET order_status=$1,payment_status=$1,slip_review_note=$2,reviewed_by=$3,reviewed_at=$4,updated_at=$4
        WHERE id=$5 RETURNING id,order_code AS "orderCode",order_status AS "orderStatus",payment_status AS "paymentStatus"`,
      [status, note, user.id === 'legacy' ? null : user.id, now, orderId],
    )
    if (decision === 'reject') await restoreStock(client, orderId, now)
    await client.query('COMMIT')
    await writeAudit({ user, action: decision === 'confirm' ? 'confirm_payment' : 'reject_payment', entityType: 'store_order', entityId: orderId, beforeData: { orderCode: before.order_code, orderStatus: before.order_status, paymentStatus: before.payment_status }, afterData: { ...result.rows[0], note } })
    return result.rows[0]
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

const STATUS_FLOW = { confirmed: ['preparing', 'cancelled'], preparing: ['shipped', 'cancelled'], shipped: ['delivered'], delivered: [], rejected: [], cancelled: [], pending_review: ['cancelled'] }

export async function updateStoreOrderStatus(user, orderId, nextStatus) {
  const db = getDatabasePool()
  const client = await db.connect()
  try {
    await client.query('BEGIN')
    const before = (await client.query('SELECT id,order_code,order_status FROM store_orders WHERE id=$1 FOR UPDATE', [orderId])).rows[0]
    if (!before) throw new Error('ไม่พบออเดอร์นี้')
    if (!STATUS_FLOW[before.order_status]?.includes(nextStatus)) throw new Error(`เปลี่ยนสถานะจาก ${before.order_status} เป็น ${nextStatus} ไม่ได้`)
    const now = Date.now()
    await client.query('UPDATE store_orders SET order_status=$1,updated_at=$2 WHERE id=$3', [nextStatus, now, orderId])
    if (nextStatus === 'cancelled') await restoreStock(client, orderId, now)
    await client.query('COMMIT')
    await writeAudit({ user, action: 'update_status', entityType: 'store_order', entityId: orderId, beforeData: { orderCode: before.order_code, orderStatus: before.order_status }, afterData: { orderCode: before.order_code, orderStatus: nextStatus } })
    return { id: orderId, orderStatus: nextStatus }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

export async function getSlipForAdmin(orderId) {
  const result = await getDatabasePool().query('SELECT slip_asset_key,slip_mime_type FROM store_orders WHERE id=$1', [orderId])
  const order = result.rows[0]
  if (!order?.slip_asset_key) return null
  const blob = await (await slipStore()).get(order.slip_asset_key, { type: 'arrayBuffer' })
  if (!blob) return null
  return { bytes: Buffer.from(blob), mimeType: order.slip_mime_type }
}

export async function updateShipping(user, orderId, input) {
  const db = getDatabasePool()
  const provider = cleanText(input.provider || 'Thailand Post', 80)
  const trackingNumber = cleanText(input.trackingNumber, 60).toUpperCase().replace(/\s+/g, '')
  if (!trackingNumber) throw new Error('กรุณาใส่เลขพัสดุ')
  const before = (await db.query('SELECT id,order_code,order_status,shipping_provider,tracking_number FROM store_orders WHERE id=$1', [orderId])).rows[0]
  if (!before) throw new Error('ไม่พบออเดอร์นี้')
  if (['pending_review', 'rejected', 'cancelled'].includes(before.order_status)) throw new Error('ต้องยืนยันการชำระเงินก่อนใส่เลขพัสดุ')
  const now = Date.now()
  const result = await db.query(
    `UPDATE store_orders SET shipping_provider=$1,tracking_number=$2,order_status=CASE WHEN order_status='delivered' THEN order_status ELSE 'shipped' END,updated_at=$3 WHERE id=$4
     RETURNING id,order_code AS "orderCode",shipping_provider AS "shippingProvider",tracking_number AS "trackingNumber",order_status AS "orderStatus"`,
    [provider, trackingNumber, now, orderId],
  )
  await writeAudit({ user, action: 'update_shipping', entityType: 'store_order', entityId: orderId, beforeData: { orderCode: before.order_code, orderStatus: before.order_status, shippingProvider: before.shipping_provider, trackingNumber: before.tracking_number }, afterData: result.rows[0] })
  return result.rows[0]
}

export async function listAuditLogs({ limit = 100, entityType = '', actor = '', query = '', before = '' } = {}) {
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 100))
  const params = []
  const where = []
  if (entityType) { params.push(entityType); where.push(`entity_type=$${params.length}`) }
  if (actor) { params.push(actor); where.push(`actor_id=$${params.length}`) }
  if (query) { params.push(`%${String(query).slice(0, 80)}%`); where.push(`(entity_id ILIKE $${params.length} OR action ILIKE $${params.length} OR actor_label ILIKE $${params.length} OR after_data::text ILIKE $${params.length})`) }
  if (Number(before) > 0) { params.push(Number(before)); where.push(`created_at<$${params.length}`) }
  params.push(safeLimit)
  const result = await getDatabasePool().query(
    `SELECT id,actor_id AS "actorId",actor_label AS "actorLabel",action,entity_type AS "entityType",entity_id AS "entityId",
            before_data AS "beforeData",after_data AS "afterData",created_at AS "createdAt"
       FROM audit_logs ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT $${params.length}`,
    params,
  )
  return result.rows
}

// Small, comparable snapshot of an admin order for the audit trail.
export function adminOrderAuditSnapshot(order) {
  if (!order) return null
  return {
    orderCode: order.order_code ?? order.orderCode ?? null,
    customerName: order.customer_name ?? order.customerName ?? '',
    lineName: order.line_name ?? order.lineName ?? '',
    paymentStatus: order.payment_status ?? order.paymentStatus ?? '',
    shippingStatus: order.shipping_status ?? order.shippingStatus ?? '',
    totalSales: Number(order.total_sales ?? order.totalSales ?? 0),
    bankTotal: Number(order.bank_total ?? order.bankTotal ?? 0),
    trackingNumber: order.tracking_number ?? order.trackingNumber ?? '',
    itemCount: Number(order.quantity ?? 0),
  }
}
