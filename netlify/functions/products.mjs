import { randomUUID } from 'node:crypto'
import { getSessionSecret, hasValidSession, jsonResponse, sessionCookie, createSessionToken, sameOriginRequest } from '../lib/session.mjs'
import { addStockLot, deleteProduct, deleteStockLot, getProduct, InsufficientStockError, listProducts, removeStock, saveProduct } from '../lib/database.mjs'

const MAX_IMAGE_LENGTH = 60_000

function cleanNumber(value, { integer = false, nullable = false } = {}) {
  if (nullable && (value === null || value === undefined || value === '')) return null
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0 || number > 10_000_000) return undefined
  return integer ? Math.round(number) : Math.round(number * 100) / 100
}

/** Returns a clean product, or a string describing what is wrong. */
function parseProduct(input, id) {
  if (!input || typeof input !== 'object') return 'Invalid product.'
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (!name || name.length > 200) return 'A product name of 1–200 characters is required.'
  const image = typeof input.image === 'string' ? input.image : ''
  if (image && (image.length > MAX_IMAGE_LENGTH || !/^(data:image\/(webp|jpeg|png);base64,|https:\/\/)/.test(image))) return 'The product photo is not valid.'
  const isPreorder = Boolean(input.isPreorder)
  const isReady = input.isReady === undefined ? !isPreorder : Boolean(input.isReady)
  if (!isPreorder && !isReady) return 'Choose preorder, ready to ship, or both.'
  const price = cleanNumber(input.price ?? 0)
  const preorderPrice = cleanNumber(input.preorderPrice, { nullable: true })
  const preorderEstCost = cleanNumber(input.preorderEstCost, { nullable: true })
  if (price === undefined || preorderPrice === undefined || preorderEstCost === undefined) return 'Prices and costs must be zero or more.'
  if (isPreorder && preorderPrice === null) return 'A preorder price is required.'
  if (isReady && price <= 0) return 'A ready-to-ship price is required.'
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 500) : ''
  return { id, name, image, note, isPreorder, isReady, price, preorderPrice, preorderEstCost }
}

/** Returns a clean stock lot, or a string describing what is wrong. Costs are per unit; China shipping is for the whole lot. */
function parseLot(input) {
  if (!input || typeof input !== 'object') return 'Invalid stock lot.'
  const productId = String(input.productId ?? '')
  if (!/^[\w-]{1,80}$/.test(productId)) return 'Invalid product ID.'
  const qtyIn = cleanNumber(input.qty, { integer: true })
  if (!qtyIn || qtyIn > 100_000) return 'Quantity must be at least 1.'
  const costRMB = cleanNumber(input.costRMB, { nullable: true })
  const rate = cleanNumber(input.rate, { nullable: true })
  const chinaShip = cleanNumber(input.chinaShip ?? 0)
  const salePrice = cleanNumber(input.salePrice, { nullable: true })
  let costTHB = cleanNumber(input.costTHB, { nullable: true })
  if ([costRMB, rate, chinaShip, salePrice, costTHB].includes(undefined)) return 'Costs and prices must be zero or more.'
  if (costTHB === null && costRMB !== null && rate) costTHB = Math.round(costRMB * rate * 100) / 100
  if (costTHB === null) return 'A cost in THB, or a cost in CNY with a rate, is required.'
  const unitCost = Math.round((costTHB + chinaShip / qtyIn) * 100) / 100
  const receivedAt = Number.isFinite(Number(input.receivedAt)) && Number(input.receivedAt) > 0 ? Number(input.receivedAt) : Date.now()
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 300) : ''
  return { id: `lot-${randomUUID()}`, productId, qtyIn, costRMB, rate, costTHB, chinaShip, unitCost, salePrice, note, receivedAt }
}

// Admin-only product catalog. Stock is added as lots and leaves oldest lot first.
export default async function handler(request) {
  const secret = getSessionSecret()
  const adminUsername = process.env.SWEETIE_ADMIN_USERNAME || 'admin'
  if (!secret) return jsonResponse(503, { error: 'The server is not set up yet.' })
  const session = hasValidSession(request)
  if (!session || session.username !== adminUsername) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' })
  const headers = { 'set-cookie': sessionCookie(request, createSessionToken(session.username, secret)) }

  try {
    if (request.method === 'GET') return jsonResponse(200, { products: await listProducts() }, headers)
    if (!['POST', 'PUT', 'DELETE'].includes(request.method)) return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'GET, POST, PUT, DELETE' })
    if (!sameOriginRequest(request)) return jsonResponse(403, { error: 'Requests must come from this site.' }, headers)

    const params = new URL(request.url).searchParams
    if (request.method === 'DELETE') {
      const lotId = params.get('lot')
      if (lotId !== null) {
        if (!/^[\w-]{1,80}$/.test(lotId)) return jsonResponse(400, { error: 'Invalid lot ID.' }, headers)
        const result = await deleteStockLot(lotId)
        if (result === 'in_use') return jsonResponse(409, { error: 'Items from this lot were already sold or removed.', code: 'lot_in_use' }, headers)
        return result ? jsonResponse(200, { product: result }, headers) : jsonResponse(404, { error: 'Lot not found.' }, headers)
      }
      const id = params.get('id') ?? ''
      if (!/^[\w-]{1,80}$/.test(id)) return jsonResponse(400, { error: 'Invalid product ID.' }, headers)
      return (await deleteProduct(id)) ? jsonResponse(200, { ok: true }, headers) : jsonResponse(404, { error: 'Product not found.' }, headers)
    }

    let body
    try { body = await request.json() } catch { return jsonResponse(400, { error: 'Invalid product request.' }, headers) }

    if (request.method === 'POST' && body?.lot) {
      const lot = parseLot(body.lot)
      if (typeof lot === 'string') return jsonResponse(400, { error: lot }, headers)
      const product = await addStockLot(lot)
      return product ? jsonResponse(201, { product }, headers) : jsonResponse(404, { error: 'Product not found.' }, headers)
    }
    if (request.method === 'POST' && body?.remove) {
      const productId = String(body.remove.productId ?? '')
      const qty = cleanNumber(body.remove.qty, { integer: true })
      const reason = typeof body.remove.reason === 'string' ? body.remove.reason.trim().slice(0, 200) : ''
      if (!/^[\w-]{1,80}$/.test(productId) || !qty || !reason) return jsonResponse(400, { error: 'A product, a quantity of at least 1 and a reason are required.' }, headers)
      if (!(await getProduct(productId))) return jsonResponse(404, { error: 'Product not found.' }, headers)
      try {
        return jsonResponse(200, { product: await removeStock(productId, qty, reason) }, headers)
      } catch (error) {
        if (error instanceof InsufficientStockError) return jsonResponse(409, { error: error.message, code: 'insufficient_stock', products: error.products }, headers)
        throw error
      }
    }

    const id = request.method === 'POST' ? `product-${randomUUID()}` : String(body?.product?.id ?? '')
    if (request.method === 'PUT' && !/^[\w-]{1,80}$/.test(id)) return jsonResponse(400, { error: 'Invalid product ID.' }, headers)
    const product = parseProduct(body?.product, id)
    if (typeof product === 'string') return jsonResponse(400, { error: product }, headers)
    if (request.method === 'PUT' && !(await getProduct(id))) return jsonResponse(404, { error: 'Product not found.' }, headers)
    return jsonResponse(request.method === 'POST' ? 201 : 200, { product: await saveProduct(product) }, headers)
  } catch (error) {
    console.error('Product request failed.', error instanceof Error ? error.message : error)
    return jsonResponse(500, { error: 'Could not update products.' }, headers)
  }
}
