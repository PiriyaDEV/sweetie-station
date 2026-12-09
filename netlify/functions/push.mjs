import { getSessionSecret, hasValidSession, jsonResponse, sessionCookie, createSessionToken, sameOriginRequest } from '../lib/session.mjs'
import { deletePushSubscription, savePushSubscription } from '../lib/database.mjs'
import { getVapidKeys, sendTestNotification, validPushSubscription } from '../lib/push.mjs'

// Admin-only: give the browser the VAPID public key and remember which devices want chat notifications.
export default async function handler(request) {
  const secret = getSessionSecret()
  const adminUsername = process.env.SWEETIE_ADMIN_USERNAME || 'admin'
  if (!secret) return jsonResponse(503, { error: 'Netlify Database access is not configured.' })
  const session = hasValidSession(request)
  if (!session || session.username !== adminUsername) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' })
  const headers = { 'set-cookie': sessionCookie(request, createSessionToken(session.username, secret)) }

  if (request.method === 'GET') {
    try {
      const { publicKey } = await getVapidKeys()
      return jsonResponse(200, { publicKey }, headers)
    } catch (error) {
      console.error('Could not read VAPID keys.', error instanceof Error ? error.message : error)
      return jsonResponse(500, { error: 'Notifications are not available right now.' }, headers)
    }
  }

  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'GET, POST' })
  if (!sameOriginRequest(request)) return jsonResponse(403, { error: 'Requests must come from this site.' }, headers)
  let body
  try { body = await request.json() } catch { return jsonResponse(400, { error: 'Invalid notification request.' }, headers) }

  try {
    if (body?.action === 'subscribe') {
      if (!validPushSubscription(body.subscription)) return jsonResponse(400, { error: 'Invalid push subscription.' }, headers)
      await savePushSubscription(body.subscription, request.headers.get('user-agent') || '')
      return jsonResponse(200, { ok: true }, headers)
    }
    if (body?.action === 'unsubscribe') {
      if (typeof body.endpoint !== 'string' || !body.endpoint) return jsonResponse(400, { error: 'An endpoint is required.' }, headers)
      await deletePushSubscription(body.endpoint)
      return jsonResponse(200, { ok: true }, headers)
    }
    if (body?.action === 'test') {
      if (typeof body.endpoint !== 'string' || !body.endpoint) return jsonResponse(400, { error: 'An endpoint is required.' }, headers)
      const sent = await sendTestNotification(body.endpoint)
      return sent ? jsonResponse(200, { ok: true }, headers) : jsonResponse(404, { error: 'This device is not subscribed.' }, headers)
    }
  } catch (error) {
    console.error('Push subscription update failed.', error instanceof Error ? error.message : error)
    return jsonResponse(500, { error: 'Could not update notifications.' }, headers)
  }
  return jsonResponse(400, { error: 'Unknown notification action.' }, headers)
}
