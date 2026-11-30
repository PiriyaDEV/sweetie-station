import { getSessionSecret, jsonResponse, sessionCookie, createSessionToken, sameOriginRequest } from '../lib/session.mjs'
import { resolveAdminSession } from '../lib/admin-auth.mjs'
import { createAppSheet, listOrdersPage } from '../lib/database.mjs'

export default async function handler(request) {
  const secret = getSessionSecret()
  if (!secret) return jsonResponse(503, { error: 'Netlify Database access is not configured.' })

  const user = await resolveAdminSession(request)
  if (!user) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' })
  const token = createSessionToken(user.email, secret, Date.now(), user.id === 'legacy' ? {} : { userId: user.id, role: user.role })
  const headers = { 'set-cookie': sessionCookie(request, token) }

  if (request.method === 'POST') {
    if (!sameOriginRequest(request)) return jsonResponse(403, { error: 'Requests must come from this site.' }, headers)
    let body
    try { body = await request.json() } catch { return jsonResponse(400, { error: 'Invalid sheet request.' }, headers) }
    if (!body || typeof body.name !== 'string' || !['sales', 'haul'].includes(body.kind) || !/^(jan|feb|mar|apr|may|june|july|aug|sep|oct|nov|dec)$/.test(String(body.monthKey ?? '')) || !Number.isInteger(Number(body.year))) {
      return jsonResponse(400, { error: 'A sheet name, kind, month, and year are required.' }, headers)
    }
    try {
      const sheet = await createAppSheet({
        name: body.name.trim(),
        kind: body.kind,
        monthKey: body.monthKey,
        year: Number(body.year),
        templateSheetId: body.templateGid,
      })
      return jsonResponse(201, { ok: true, sheet }, headers)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not create an app sheet.'
      return jsonResponse(500, { error: message }, headers)
    }
  }

  if (request.method !== 'GET') return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'GET, POST' })
  const url = new URL(request.url)
  const sheetId = url.searchParams.get('gid') ?? ''
  const offset = Number(url.searchParams.get('offset') ?? 0)
  const limit = Number(url.searchParams.get('limit') ?? 120)
  if (!/^[\w-]{1,120}$/.test(sheetId) || !Number.isFinite(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 1000) {
    return jsonResponse(400, { error: 'Invalid database sheet page request.' }, headers)
  }

  try {
    const page = await listOrdersPage(sheetId, offset, limit)
    return jsonResponse(200, page, headers)
  } catch (error) {
    console.error('Database sheet page read failed.', { sheetId, offset, limit, message: error instanceof Error ? error.message : 'Unknown database error.' })
    return jsonResponse(500, { error: 'Could not read orders from Netlify Database.' }, headers)
  }
}
