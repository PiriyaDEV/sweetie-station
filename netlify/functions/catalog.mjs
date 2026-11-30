import { getSessionSecret, jsonResponse, sessionCookie, createSessionToken, sameOriginRequest } from '../lib/session.mjs'
import { canManageCatalog, resolveAdminSession } from '../lib/admin-auth.mjs'
import { randomUUID } from 'node:crypto'
import { getStore } from '@netlify/blobs'
import { listAdminCatalog, saveCategory, saveProduct, writeAudit } from '../lib/commerce.mjs'

export default async function handler(request) {
  const user = await resolveAdminSession(request)
  if (!user) return jsonResponse(401, { error: 'Please sign in.' })
  const secret = getSessionSecret()
  const token = createSessionToken(user.email, secret, Date.now(), user.id === 'legacy' ? {} : { userId: user.id, role: user.role })
  const headers = { 'set-cookie': sessionCookie(request, token) }
  if (request.method === 'GET') {
    try { return jsonResponse(200, await listAdminCatalog(), headers) }
    catch { return jsonResponse(503, { error: 'Could not load the catalog. Apply the store migration first.' }, headers) }
  }
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'GET, POST' })
  if (!sameOriginRequest(request)) return jsonResponse(403, { error: 'Requests must come from this site.' }, headers)
  if (!canManageCatalog(user)) return jsonResponse(403, { error: 'You do not have permission to manage products.' }, headers)
  let body
  try { body = await request.json() } catch { return jsonResponse(400, { error: 'Invalid catalog request.' }, headers) }
  try {
    if (body?.type === 'category') return jsonResponse(200, { category: await saveCategory(user, body.category ?? {}) }, headers)
    if (body?.type === 'image') {
      const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(body.dataUrl ?? ''))
      if (!match) return jsonResponse(400, { error: 'Upload a PNG, JPG, or WebP image.' }, headers)
      const bytes = Buffer.from(match[2], 'base64')
      if (!bytes.length || bytes.length > 4 * 1024 * 1024) return jsonResponse(400, { error: 'Product images must be 4 MB or smaller.' }, headers)
      const key = `products/${randomUUID()}.${match[1].split('/')[1].replace('jpeg', 'jpg')}`
      await getStore({ name: 'sweetie-product-images' }).set(key, bytes, { metadata: { mimeType: match[1] } })
      await writeAudit({ user, action: 'upload_image', entityType: 'product_image', entityId: key })
      return jsonResponse(200, { url: `/api/product-image?key=${encodeURIComponent(key)}` }, headers)
    }
    if (body?.type === 'product') return jsonResponse(200, { product: await saveProduct(user, body.product ?? {}) }, headers)
    return jsonResponse(400, { error: 'Request type must be category or product.' }, headers)
  } catch (error) {
    if (error?.code === '23505') return jsonResponse(409, { error: String(error.constraint || '').includes('sku') ? 'SKU นี้มีอยู่แล้ว กรุณาใช้ SKU อื่น' : 'ชื่อนี้มีอยู่แล้ว กรุณาใช้ชื่ออื่น' }, headers)
    const message = error instanceof Error ? error.message : 'Could not save catalog data.'
    return jsonResponse(/required/i.test(message) ? 400 : 503, { error: message }, headers)
  }
}
