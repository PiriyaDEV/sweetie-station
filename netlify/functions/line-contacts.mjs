import { getSessionSecret, jsonResponse, sessionCookie, createSessionToken } from '../lib/session.mjs'
import { resolveAdminSession } from '../lib/admin-auth.mjs'
import { listLineContacts } from '../lib/database.mjs'

export default async function handler(request) {
  const secret = getSessionSecret()
  if (!secret) return jsonResponse(503, { error: 'Netlify Database access is not configured.' })
  const user = await resolveAdminSession(request)
  if (!user) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' })
  const token = createSessionToken(user.email, secret, Date.now(), user.id === 'legacy' ? {} : { userId: user.id, role: user.role })
  const headers = { 'set-cookie': sessionCookie(request, token) }
  if (request.method !== 'GET') return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'GET' })
  try {
    return jsonResponse(200, { contacts: await listLineContacts() }, headers)
  } catch {
    return jsonResponse(500, { error: 'Could not read LINE contacts from Netlify Database.' }, headers)
  }
}
