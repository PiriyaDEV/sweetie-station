import { createHmac, timingSafeEqual } from 'node:crypto'

const LINE_USER_ID = /^U[0-9a-f]{32}$/

export function isLineUserId(value) {
  return typeof value === 'string' && LINE_USER_ID.test(value)
}

// LINE signs the raw request body with the channel secret (HMAC-SHA256, base64).
export function validLineSignature(rawBody, signature, channelSecret) {
  if (!signature || !channelSecret) return false
  const expected = createHmac('sha256', channelSecret).update(rawBody).digest()
  let received
  try { received = Buffer.from(signature, 'base64') } catch { return false }
  return received.length === expected.length && timingSafeEqual(received, expected)
}

// Read-only: only displayName and pictureUrl are used. Returns null if the user
// blocked the OA or is unknown (LINE answers 404).
export async function fetchLineProfile(userId, accessToken, fetchImpl = fetch) {
  const response = await fetchImpl(`https://api.line.me/v2/bot/profile/${encodeURIComponent(userId)}`, {
    headers: { authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) return null
  const body = await response.json().catch(() => null)
  if (!body || typeof body.displayName !== 'string') return null
  return { lineUserId: userId, displayName: body.displayName, pictureUrl: typeof body.pictureUrl === 'string' ? body.pictureUrl : '' }
}

export function userIdsFromEvents(events) {
  const ids = new Set()
  for (const event of Array.isArray(events) ? events : []) {
    const userId = event?.source?.userId
    if ((event?.type === 'follow' || event?.type === 'message') && isLineUserId(userId)) ids.add(userId)
  }
  return [...ids]
}

/** Customer messages from 1:1 chats, ready to store. Group and room messages are skipped. */
export function messagesFromEvents(events) {
  const messages = []
  for (const event of Array.isArray(events) ? events : []) {
    if (event?.type !== 'message' || event?.source?.type !== 'user') continue
    const userId = event.source.userId
    const message = event.message
    if (!isLineUserId(userId) || !message || typeof message.id !== 'string') continue
    const type = typeof message.type === 'string' ? message.type : 'unknown'
    let text = ''
    let payload = {}
    if (type === 'text') text = String(message.text ?? '')
    else if (type === 'sticker') payload = { packageId: String(message.packageId ?? ''), stickerId: String(message.stickerId ?? '') }
    else if (type === 'location') {
      text = [message.title, message.address].filter(Boolean).join(' · ')
      payload = { latitude: Number(message.latitude) || 0, longitude: Number(message.longitude) || 0 }
    } else if (type === 'file') {
      text = String(message.fileName ?? '')
      payload = { fileSize: Number(message.fileSize) || 0 }
    } else if (type === 'image' || type === 'video' || type === 'audio') {
      const provider = message.contentProvider
      payload = provider?.type === 'external' ? { originalContentUrl: String(provider.originalContentUrl ?? ''), previewImageUrl: String(provider.previewImageUrl ?? '') } : {}
      if (type !== 'image') payload.duration = Number(message.duration) || 0
    }
    const markAsReadToken = typeof message.markAsReadToken === 'string' && message.markAsReadToken ? message.markAsReadToken : undefined
    messages.push({ messageId: message.id, lineUserId: userId, sender: 'customer', type, text, payload, timestamp: Number(event.timestamp) || Date.now(), markAsReadToken })
  }
  return messages
}

export function unsentMessageIdsFromEvents(events) {
  return (Array.isArray(events) ? events : [])
    .filter((event) => event?.type === 'unsend' && typeof event?.unsend?.messageId === 'string')
    .map((event) => event.unsend.messageId)
}

/**
 * Sends messages to one user. The retry key makes a repeated request (after a timeout) safe:
 * LINE answers 409 instead of delivering the message twice.
 */
export async function pushLineMessages(to, messages, accessToken, retryKey, fetchImpl = fetch) {
  const response = await fetchImpl('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json', 'x-line-retry-key': retryKey },
    body: JSON.stringify({ to, messages }),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok && response.status !== 409) {
    const error = new Error(typeof body?.message === 'string' ? body.message : `LINE push failed (${response.status})`)
    error.status = response.status
    throw error
  }
  return { sentMessageIds: Array.isArray(body?.sentMessages) ? body.sentMessages.map((item) => String(item.id)) : [] }
}

/** Image, video or audio that a customer sent. LINE keeps it for a limited time only. */
/** Marks the customer's message, and every earlier one in that chat, as read in LINE OA. Needs Chat turned on in LINE OA Manager. */
export async function markLineMessagesRead(markAsReadToken, accessToken, fetchImpl = fetch) {
  const response = await fetchImpl('https://api.line.me/v2/bot/chat/markAsRead', {
    method: 'POST',
    headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ markAsReadToken }),
  })
  if (!response.ok) throw new Error(`LINE mark as read failed with HTTP ${response.status}.`)
}

export async function fetchLineContent(messageId, accessToken, fetchImpl = fetch) {
  return fetchImpl(`https://api-data.line.me/v2/bot/message/${encodeURIComponent(messageId)}/content`, {
    headers: { authorization: `Bearer ${accessToken}` },
  })
}
