import { getSessionSecret, createSessionToken, sessionCookie, jsonResponse } from '../lib/session.mjs'
import { resolveAdminSession } from '../lib/admin-auth.mjs'
import { getSlipForAdmin } from '../lib/commerce.mjs'

export default async function handler(request) {
  if (request.method !== 'GET') return jsonResponse(405, { error: 'Method not allowed.' }, { allow: 'GET' })
  const user = await resolveAdminSession(request)
  if (!user) return jsonResponse(401, { error: 'Please sign in.' })
  const id = new URL(request.url).searchParams.get('id') || ''
  if (!/^[\w-]{1,80}$/.test(id)) return jsonResponse(400, { error: 'Invalid order id.' })
  try {
    const slip = await getSlipForAdmin(id)
    if (!slip) return jsonResponse(404, { error: 'Slip not found.' })
    const secret = getSessionSecret()
    const token = createSessionToken(user.email, secret, Date.now(), user.id === 'legacy' ? {} : { userId: user.id, role: user.role })
    return new Response(slip.bytes, {
      status: 200,
      headers: {
        'content-type': slip.mimeType,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
        'set-cookie': sessionCookie(request, token),
      },
    })
  } catch { return jsonResponse(503, { error: 'Could not load this slip.' }) }
}
