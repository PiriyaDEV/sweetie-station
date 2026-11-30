import { createHmac, timingSafeEqual } from 'node:crypto'
import { getChannelCredentialsPartial } from '../lib/channels.mjs'
import { recordInboundMessage } from '../lib/inbox.mjs'

function matchesSignature(raw, signature, secret) {
  if (!signature || !secret || !signature.startsWith('sha256=')) return false
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`)
  const actual = Buffer.from(signature)
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

// Public endpoint for Facebook Page and Instagram messaging webhooks.
export default async function handler(request) {
  const meta = await getChannelCredentialsPartial('facebook')
  if (request.method === 'GET') {
    const url = new URL(request.url)
    const mode = url.searchParams.get('hub.mode')
    const token = url.searchParams.get('hub.verify_token')
    const challenge = url.searchParams.get('hub.challenge')
    if (mode === 'subscribe' && token && meta.webhookVerifyToken && token === meta.webhookVerifyToken && challenge) {
      return new Response(challenge, { status: 200, headers: { 'content-type': 'text/plain' } })
    }
    return new Response('Forbidden', { status: 403 })
  }
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const raw = await request.text()
  if (!matchesSignature(raw, request.headers.get('x-hub-signature-256') || '', meta.appSecret || '')) return new Response('Invalid signature', { status: 401 })
  let payload
  try { payload = JSON.parse(raw) } catch { return new Response('Invalid payload', { status: 400 }) }
  const channel = payload.object === 'instagram' ? 'instagram' : 'facebook'
  for (const entry of Array.isArray(payload.entry) ? payload.entry : []) {
    const events = [...(entry.messaging || []), ...(entry.changes || []).map((change) => change.value).filter((value) => value?.sender && value?.message)]
    for (const event of events) {
      const senderId = String(event.sender?.id || '')
      const recipientId = String(event.recipient?.id || entry.id || '')
      const message = event.message
      if (!senderId || !message || message.is_echo || !message.mid) continue
      try {
        await recordInboundMessage({
          channel,
          externalConversationId: `${recipientId}:${senderId}`,
          customerId: senderId,
          externalMessageId: message.mid,
          body: message.text || (Array.isArray(message.attachments) && message.attachments.length ? '[ไฟล์แนบ]' : ''),
          attachments: Array.isArray(message.attachments) ? message.attachments.map((item) => ({ type: item.type, url: item.payload?.url || '' })) : [],
          at: Number(event.timestamp) || Date.now(),
        })
      } catch {
        // Keep acknowledging the webhook so Meta does not disable it.
      }
    }
  }
  return new Response('EVENT_RECEIVED', { status: 200 })
}
