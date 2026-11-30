import { getSessionSecret, jsonResponse, sessionCookie, createSessionToken } from '../lib/session.mjs'
import { canManageTeam, resolveAdminSession } from '../lib/admin-auth.mjs'
import { listAuditLogs } from '../lib/commerce.mjs'

export default async function handler(request) {
  const user = await resolveAdminSession(request)
  if (!user) return jsonResponse(401, { error: 'Please sign in.' })
  const token = createSessionToken(user.email, getSessionSecret(), Date.now(), user.id === 'legacy' ? {} : { userId: user.id, role: user.role })
  const headers = { 'set-cookie': sessionCookie(request, token) }
  if (request.method !== 'GET') return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'GET' })
  if (!canManageTeam(user)) return jsonResponse(403, { error: 'Only owner/admin can read the audit log.' }, headers)
  try {
    const url = new URL(request.url)
    const read = (key) => url.searchParams.get(key) ?? ''
    return jsonResponse(200, { logs: await listAuditLogs({ limit: read('limit'), entityType: read('type'), actor: read('actor'), query: read('q'), before: read('before') }) }, headers)
  } catch { return jsonResponse(503, { error: 'Could not read audit logs.' }, headers) }
}
