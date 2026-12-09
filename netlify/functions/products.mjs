import { randomUUID } from 'node:crypto'
import { getSessionSecret, hasValidSession, jsonResponse, sessionCookie, createSessionToken, sameOriginRequest } from '../lib/session.mjs'
import { deleteProduct, listProducts, saveProduct } from '../lib/database.mjs'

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
  const price = cleanNumber(input.price)
  const costRMB = cleanNumber(input.costRMB, { nullable: true })
  const stock = cleanNumber(input.stock, { integer: true })
  if (price === undefined || costRMB === undefined || stock === undefined) return 'Price, cost and stock must be zero or more.'
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 500) : ''
  return { id, name, image, price, costRMB, stock, note }
}

// Admin-only product stock catalog.
export default async function handler(request) {
  const secret = getSessionSecret()
  const adminUsername = process.env.SWEETIE_ADMIN_USERNAME || 'admin'
  if (!secret) return jsonResponse(503, { error: 'Netlify Database access is not configured.' })
  const session = hasValidSession(request)
  if (!session || session.username !== adminUsername) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' })
  const headers = { 'set-cookie': sessionCookie(request, createSessionToken(session.username, secret)) }

  try {
    if (request.method === 'GET') return jsonResponse(200, { products: await listProducts() }, headers)
    if (!['POST', 'PUT', 'DELETE'].includes(request.method)) return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'GET, POST, PUT, DELETE' })
    if (!sameOriginRequest(request)) return jsonResponse(403, { error: 'Requests must come from this site.' }, headers)

    if (request.method === 'DELETE') {
      const id = new URL(request.url).searchParams.get('id') ?? ''
      if (!/^[\w-]{1,80}$/.test(id)) return jsonResponse(400, { error: 'Invalid product ID.' }, headers)
      return (await deleteProduct(id)) ? jsonResponse(200, { ok: true }, headers) : jsonResponse(404, { error: 'Product not found.' }, headers)
    }

    let body
    try { body = await request.json() } catch { return jsonResponse(400, { error: 'Invalid product request.' }, headers) }
    const id = request.method === 'POST' ? `product-${randomUUID()}` : String(body?.product?.id ?? '')
    if (request.method === 'PUT' && !/^[\w-]{1,80}$/.test(id)) return jsonResponse(400, { error: 'Invalid product ID.' }, headers)
    const product = parseProduct(body?.product, id)
    if (typeof product === 'string') return jsonResponse(400, { error: product }, headers)
    if (request.method === 'PUT' && !(await listProducts()).some((item) => item.id === id)) return jsonResponse(404, { error: 'Product not found.' }, headers)
    return jsonResponse(request.method === 'POST' ? 201 : 200, { product: await saveProduct(product) }, headers)
  } catch (error) {
    console.error('Product request failed.', error instanceof Error ? error.message : error)
    return jsonResponse(500, { error: 'Could not update products in Netlify Database.' }, headers)
  }
}
