import { getSessionSecret, hasValidSession, jsonResponse, sessionCookie, createSessionToken } from '../lib/session.mjs'
import { parcelStatus } from '../lib/thailand-post.mjs'

// GET /api/tracking?barcode=EY123456789TH[&refresh=1] — Thailand Post status of one parcel, for the order page.
export default async function handler(request) {
  const secret = getSessionSecret()
  const adminUsername = process.env.SWEETIE_ADMIN_USERNAME || 'admin'
  if (!secret) return jsonResponse(503, { error: 'The server is not set up yet.' })
  const session = hasValidSession(request)
  if (!session || session.username !== adminUsername) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' })
  const headers = { 'set-cookie': sessionCookie(request, createSessionToken(session.username, secret)), 'cache-control': 'no-store' }
  if (request.method !== 'GET') return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'GET' })
  const url = new URL(request.url)
  const result = await parcelStatus(url.searchParams.get('barcode'), { refresh: url.searchParams.get('refresh') === '1' })
  return jsonResponse(200, result, headers)
}
