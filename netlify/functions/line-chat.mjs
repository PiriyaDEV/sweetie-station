import { randomUUID } from 'node:crypto'
import { getSessionSecret, hasValidSession, jsonResponse, sessionCookie, createSessionToken, sameOriginRequest } from '../lib/session.mjs'
import { listChatThreads, listChatMessages, markChatRead, insertLineMessage, getLineContact } from '../lib/database.mjs'
import { isLineUserId, pushLineMessages, fetchLineContent, markLineMessagesRead } from '../lib/line.mjs'

const MAX_TEXT_LENGTH = 5000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Admin-only LINE OA inbox: list chats, read a chat, reply, and mark a chat as read.
export default async function handler(request) {
  const secret = getSessionSecret()
  const adminUsername = process.env.SWEETIE_ADMIN_USERNAME || 'admin'
  const accessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN || ''
  if (!secret) return jsonResponse(503, { error: 'Netlify Database access is not configured.' })
  const session = hasValidSession(request)
  if (!session || session.username !== adminUsername) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' })
  const headers = { 'set-cookie': sessionCookie(request, createSessionToken(session.username, secret)) }
  const url = new URL(request.url)

  if (request.method === 'GET') {
    const contentId = url.searchParams.get('content')
    if (contentId !== null) {
      if (!/^\d{1,40}$/.test(contentId)) return jsonResponse(400, { error: 'Invalid message ID.' }, headers)
      if (!accessToken) return jsonResponse(503, { error: 'LINE is not configured.' }, headers)
      const upstream = await fetchLineContent(contentId, accessToken).catch(() => null)
      if (!upstream?.ok) return jsonResponse(upstream?.status === 404 ? 404 : 502, { error: 'This file is no longer available from LINE.' }, headers)
      return new Response(upstream.body, {
        status: 200,
        headers: { ...headers, 'content-type': upstream.headers.get('content-type') || 'application/octet-stream', 'cache-control': 'private, max-age=86400' },
      })
    }

    const userId = url.searchParams.get('userId')
    try {
      if (userId === null) return jsonResponse(200, { threads: await listChatThreads() }, headers)
      if (!isLineUserId(userId)) return jsonResponse(400, { error: 'Invalid LINE user ID.' }, headers)
      const before = Number(url.searchParams.get('before') ?? 0)
      const limit = Number(url.searchParams.get('limit') ?? 100)
      if (!Number.isFinite(before) || before < 0 || !Number.isInteger(limit) || limit < 1 || limit > 500) return jsonResponse(400, { error: 'Invalid page request.' }, headers)
      const [page, contact] = await Promise.all([listChatMessages(userId, { before, limit }), getLineContact(userId)])
      return jsonResponse(200, { ...page, contact }, headers)
    } catch (error) {
      console.error('LINE chat read failed.', error instanceof Error ? error.message : error)
      return jsonResponse(500, { error: 'Could not read LINE chats from Netlify Database.' }, headers)
    }
  }

  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'GET, POST' })
  if (!sameOriginRequest(request)) return jsonResponse(403, { error: 'Requests must come from this site.' }, headers)
  let body
  try { body = await request.json() } catch { return jsonResponse(400, { error: 'Invalid chat request.' }, headers) }
  if (!body || !isLineUserId(body.userId)) return jsonResponse(400, { error: 'A valid LINE user ID is required.' }, headers)

  if (body.action === 'read') {
    try {
      const token = await markChatRead(body.userId, Number(body.readAt) > 0 ? Math.min(Number(body.readAt), Date.now()) : Date.now())
      // Keep LINE OA in step. The app's read state is saved either way.
      let lineSynced = false
      if (token && accessToken) {
        try { await markLineMessagesRead(token, accessToken); lineSynced = true } catch (error) { console.error('Could not mark the chat read in LINE OA.', error instanceof Error ? error.message : error) }
      }
      return jsonResponse(200, { ok: true, lineSynced }, headers)
    } catch {
      return jsonResponse(500, { error: 'Could not mark the chat as read.' }, headers)
    }
  }

  if (body.action !== 'send') return jsonResponse(400, { error: 'Unknown chat action.' }, headers)
  const text = typeof body.text === 'string' ? body.text.trim() : ''
  if (!text || text.length > MAX_TEXT_LENGTH) return jsonResponse(400, { error: `Messages must be 1–${MAX_TEXT_LENGTH} characters.` }, headers)
  if (!accessToken) return jsonResponse(503, { error: 'LINE is not configured.' }, headers)
  // The app sends one ID per message so a retried send is not delivered twice.
  const retryKey = typeof body.clientId === 'string' && UUID.test(body.clientId) ? body.clientId.toLowerCase() : randomUUID()
  try {
    await pushLineMessages(body.userId, [{ type: 'text', text }], accessToken, retryKey)
  } catch (error) {
    const status = error?.status === 429 ? 429 : 502
    return jsonResponse(status, { error: status === 429 ? 'The LINE OA monthly message limit has been reached.' : 'LINE did not accept the message. Please try again.' }, headers)
  }
  const message = { messageId: `admin-${retryKey}`, lineUserId: body.userId, sender: 'admin', type: 'text', text, payload: {}, timestamp: Date.now(), unsent: false }
  try {
    await insertLineMessage(message)
    await markChatRead(body.userId, message.timestamp)
  } catch (error) {
    // The customer already has the message; only the local copy is missing.
    console.error('Sent LINE message could not be stored.', error instanceof Error ? error.message : error)
  }
  return jsonResponse(201, { ok: true, message }, headers)
}
