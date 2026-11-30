import { getSessionSecret, jsonResponse, sessionCookie, createSessionToken, sameOriginRequest } from '../lib/session.mjs'
import { resolveAdminSession } from '../lib/admin-auth.mjs'
import { adminOrderAuditSnapshot, writeAudit } from '../lib/commerce.mjs'
import { upsertOrder } from '../lib/database.mjs'

const MAX_ORDER_BYTES = 5 * 1024 * 1024

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export default async function handler(request) {
  const secret = getSessionSecret()
  if (!secret) return jsonResponse(503, { error: 'Database access is not configured.' })

  const user = await resolveAdminSession(request)
  if (!user) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' })
  const token = createSessionToken(user.email, secret, Date.now(), user.id === 'legacy' ? {} : { userId: user.id, role: user.role })
  const headers = { 'set-cookie': sessionCookie(request, token) }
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

  try {
    const { before, ...result } = await upsertOrder(body.gid, body.order, request.method === 'PUT')
    try {
      await writeAudit({
        user,
        action: before ? 'update' : 'create',
        entityType: 'order',
        entityId: result.orderId,
        beforeData: adminOrderAuditSnapshot(before),
        afterData: { ...adminOrderAuditSnapshot({ ...body.order, orderCode: result.orderCode }), sheetId: body.gid },
      })
    } catch {
      // Audit tables may be missing before the migration; the order save itself already succeeded.
    }
    return jsonResponse(request.method === 'POST' ? 201 : 200, { ok: true, ...result }, headers)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not save the order to Netlify Database.'
    const status = /not found|does not exist|too large|at least one/i.test(message) ? 400 : 500
    return jsonResponse(status, { error: message }, headers)
  }
}
