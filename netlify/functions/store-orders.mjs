import { getSessionSecret, jsonResponse, sessionCookie, createSessionToken, sameOriginRequest } from '../lib/session.mjs'
import { canManageTeam, resolveAdminSession } from '../lib/admin-auth.mjs'
import { listStoreOrders, reviewStoreOrder, updateShipping, updateStoreOrderStatus } from '../lib/commerce.mjs'

export default async function handler(request) {
  const user = await resolveAdminSession(request)
  if (!user) return jsonResponse(401, { error: 'Please sign in.' })
  const secret = getSessionSecret()
  const token = createSessionToken(user.email, secret, Date.now(), user.id === 'legacy' ? {} : { userId: user.id, role: user.role })
  const headers = { 'set-cookie': sessionCookie(request, token) }
  if (request.method === 'GET') {
    const url = new URL(request.url)
    try { return jsonResponse(200, { orders: await listStoreOrders({ state: url.searchParams.get('state') ?? '', limit: url.searchParams.get('limit') }) }, headers) }
    catch { return jsonResponse(503, { error: 'Could not load store orders.' }, headers) }
  }
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'GET, POST' })
  if (!sameOriginRequest(request)) return jsonResponse(403, { error: 'Requests must come from this site.' }, headers)
  let body
  try { body = await request.json() } catch { return jsonResponse(400, { error: 'Invalid order update.' }, headers) }
  try {
    if (body?.action === 'review') {
      if (!canManageTeam(user)) return jsonResponse(403, { error: 'Only owner/admin can confirm payment.' }, headers)
      return jsonResponse(200, { order: await reviewStoreOrder(user, body.orderId, body) }, headers)
    }
    if (body?.action === 'shipping') {
      const order = await updateShipping(user, body.orderId, body)
      return jsonResponse(200, { order }, headers)
    }
    if (body?.action === 'status') {
      return jsonResponse(200, { order: await updateStoreOrderStatus(user, String(body.orderId || ''), String(body.status || '')) }, headers)
    }
    return jsonResponse(400, { error: 'Unsupported store order action.' }, headers)
  } catch (error) {
    return jsonResponse(400, { error: error instanceof Error ? error.message : 'Could not update the order.' }, headers)
  }
}
