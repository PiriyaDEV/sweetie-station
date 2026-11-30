import { validLineSignature, fetchLineProfile, userIdsFromEvents } from '../lib/line.mjs'
import { upsertLineContact } from '../lib/database.mjs'
import { getChannelCredentialsPartial } from '../lib/channels.mjs'
import { recordInboundMessage } from '../lib/inbox.mjs'

function messageText(message) {
  if (message?.type === 'text') return String(message.text || '')
  if (message?.type === 'sticker') return '[สติกเกอร์]'
  if (message?.type === 'image') return '[รูปภาพ]'
  return message?.type ? `[${message.type}]` : ''
}

// Public endpoint called by LINE. Authenticated only by the x-line-signature header.
export default async function handler(request) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const credentials = await getChannelCredentialsPartial('line')
  const channelSecret = credentials.channelSecret || ''
  const accessToken = credentials.channelAccessToken || ''
  if (!channelSecret || !accessToken) return new Response('LINE is not configured', { status: 503 })

  const rawBody = await request.text()
  if (!validLineSignature(rawBody, request.headers.get('x-line-signature'), channelSecret)) {
    return new Response('Invalid signature', { status: 401 })
  }

  let payload
  try { payload = JSON.parse(rawBody) } catch { return new Response('Bad request', { status: 400 }) }

  const profiles = new Map()
  for (const userId of userIdsFromEvents(payload.events)) {
    try {
      const profile = await fetchLineProfile(userId, accessToken)
      if (profile) {
        profiles.set(userId, profile)
        await upsertLineContact(profile)
      }
    } catch {
      // Never fail the webhook: LINE would retry and disable it after repeated errors.
    }
  }

  for (const event of Array.isArray(payload.events) ? payload.events : []) {
    const userId = event?.source?.userId
    if (event?.type !== 'message' || event?.source?.type !== 'user' || typeof userId !== 'string' || !event.message?.id) continue
    try {
      const profile = profiles.get(userId)
      await recordInboundMessage({
        channel: 'line',
        externalConversationId: userId,
        customerId: userId,
        customerName: profile?.displayName || '',
        avatarUrl: profile?.pictureUrl || '',
        externalMessageId: `line:${event.message.id}`,
        body: messageText(event.message),
        at: Number(event.timestamp) || Date.now(),
      })
    } catch {
      // Inbox tables may not be migrated yet; contacts sync above still works.
    }
  }
  return new Response('OK', { status: 200 })
}
