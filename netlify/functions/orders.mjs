import { getSessionSecret, hasValidSession, jsonResponse, sessionCookie, createSessionToken, sameOriginRequest } from '../lib/session.mjs'
import { InsufficientStockError, upsertOrder } from '../lib/database.mjs'

const MAX_ORDER_BYTES = 5 * 1024 * 1024

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export default async function handler(request) {
  const secret = getSessionSecret()
  const adminUsername = process.env.SWEETIE_ADMIN_USERNAME || 'admin'
  if (!secret) return jsonResponse(503, { error: 'Database access is not configured.' })

  const session = hasValidSession(request)
  if (!session || session.username !== adminUsername) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' })
  const headers = { 'set-cookie': sessionCookie(request, createSessionToken(session.username, secret)) }
  if (request.method !== 'POST' && request.method !== 'PUT') return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'POST, PUT' })
  if (!sameOriginRequest(request)) return jsonResponse(403, { error: 'Requests must come from this site.' }, headers)

  const contentLength = Number(request.headers.get('content-length') || 0)
  if (contentLength > MAX_ORDER_BYTES) return jsonResponse(413, { error: 'Order data is too large.' }, headers)

  let body
  try {
    const raw = await request.text()
    if (new TextEncoder().encode(raw).length > MAX_ORDER_BYTES) return jsonResponse(413, { error: 'Order data is too large.' }, headers)
    body = JSON.parse(raw)
  } catch {
    return jsonResponse(400, { error: 'Invalid order request.' }, headers)
  }
  if (!isRecord(body) || typeof body.gid !== 'string' || !/^[\w-]{1,120}$/.test(body.gid) || !isRecord(body.order) || !Array.isArray(body.order.lines) || body.order.lines.length === 0) {
    return jsonResponse(400, { error: 'A database sheet ID and at least one order item are required.' }, headers)
  }

  // A ready-to-ship item is already in hand, so its cost must be known now. Preorder costs come when they are bought.
  const readyWithoutCost = body.order.lines.filter((line) => isRecord(line) && line.fulfillment === 'ready' && (line.costRMB === null || line.costRMB === undefined || line.costRMB === ''))
  if (readyWithoutCost.length) return jsonResponse(400, { error: 'Ready-to-ship items need a cost.', code: 'ready_cost_required' }, headers)
  if (body.order.trackingNo !== undefined && (typeof body.order.trackingNo !== 'string' || body.order.trackingNo.length > 120)) return jsonResponse(400, { error: 'Invalid tracking number.' }, headers)

  try {
    const result = await upsertOrder(body.gid, body.order, request.method === 'PUT')
    return jsonResponse(request.method === 'POST' ? 201 : 200, { ok: true, ...result }, headers)
  } catch (error) {
    if (error instanceof InsufficientStockError) return jsonResponse(409, { error: error.message, code: 'insufficient_stock', products: error.products }, headers)
    const message = error instanceof Error ? error.message : 'Could not save the order to Netlify Database.'
    const status = /not found|does not exist|too large|at least one/i.test(message) ? 400 : 500
    return jsonResponse(status, { error: message }, headers)
  }
}
