import { validLineSignature, fetchLineProfile, userIdsFromEvents, messagesFromEvents, unsentMessageIdsFromEvents } from '../lib/line.mjs'
import { upsertLineContact, insertLineMessage, markLineMessagesUnsent } from '../lib/database.mjs'
import { notifyNewCustomerMessages } from '../lib/push.mjs'
import { checkSlipMessage } from '../lib/slip-check.mjs'

// Public endpoint called by LINE. Authenticated only by the x-line-signature header.
export default async function handler(request, context) {
  const channelSecret = process.env.LINE_CHANNEL_SECRET || ''
  const accessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN || ''
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  if (!channelSecret || !accessToken) return new Response('LINE is not configured', { status: 503 })

  const rawBody = await request.text()
  if (!validLineSignature(rawBody, request.headers.get('x-line-signature'), channelSecret)) {
    return new Response('Invalid signature', { status: 401 })
  }

  let payload
  try { payload = JSON.parse(rawBody) } catch { return new Response('Bad request', { status: 400 }) }

  // Never fail the webhook below: LINE would retry and disable it after repeated errors.
  const newMessages = []
  for (const message of messagesFromEvents(payload.events)) {
    try { if (await insertLineMessage(message)) newMessages.push(message) } catch (error) { console.error('Could not store LINE message.', error instanceof Error ? error.message : error) }
  }
  try { await markLineMessagesUnsent(unsentMessageIdsFromEvents(payload.events)) } catch { /* Unsend is best effort. */ }

  const contacts = new Map()
  for (const userId of userIdsFromEvents(payload.events)) {
    try {
      const profile = await fetchLineProfile(userId, accessToken)
      if (profile) {
        contacts.set(userId, profile)
        await upsertLineContact(profile)
      }
    } catch {
      // Profile refresh is best effort.
    }
  }

  // Tell the admin's devices about new customer messages; redelivered events are skipped above.
  await notifyNewCustomerMessages(newMessages, contacts)

  // Customer photos may be bank slips: check them after answering LINE, so the webhook stays fast.
  const images = newMessages.filter((message) => message.type === 'image' && message.sender === 'customer')
  if (images.length) {
    const checks = Promise.all(images.map((message) => checkSlipMessage(message, { accessToken })))
    if (typeof context?.waitUntil === 'function') context.waitUntil(checks)
    else await checks
  }
  return new Response('OK', { status: 200 })
}
