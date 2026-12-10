import { getSessionSecret, hasValidSession, jsonResponse, sessionCookie, createSessionToken, sameOriginRequest } from '../lib/session.mjs'
import { listLineContacts, saveContactAddress } from '../lib/database.mjs'

const clean = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

export default async function handler(request) {
  const secret = getSessionSecret()
  const adminUsername = process.env.SWEETIE_ADMIN_USERNAME || 'admin'
  if (!secret) return jsonResponse(503, { error: 'The server is not set up yet.' })
  const session = hasValidSession(request)
  if (!session || session.username !== adminUsername) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' })
  const headers = { 'set-cookie': sessionCookie(request, createSessionToken(session.username, secret)) }
  if (request.method !== 'GET' && request.method !== 'PUT') return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'GET, PUT' })
  try {
    if (request.method === 'GET') return jsonResponse(200, { contacts: await listLineContacts() }, headers)
    if (!sameOriginRequest(request)) return jsonResponse(403, { error: 'Requests must come from this site.' }, headers)
    // PUT remembers a customer's latest delivery address.
    const body = await request.json().catch(() => null)
    const lineUserId = String(body?.lineUserId ?? '')
    if (!/^U[0-9a-f]{32}$/i.test(lineUserId) && !/^[\w-]{1,80}$/.test(lineUserId)) return jsonResponse(400, { error: 'Invalid LINE user.' }, headers)
    const address = { name: clean(body?.address?.name, 120), phone: clean(body?.address?.phone, 40), text: clean(body?.address?.text, 600) }
    if (!address.text) return jsonResponse(400, { error: 'An address is required.' }, headers)
    await saveContactAddress(lineUserId, address)
    return jsonResponse(200, { ok: true, address }, headers)
  } catch {
    return jsonResponse(500, { error: 'Could not update LINE contacts.' }, headers)
  }
}
