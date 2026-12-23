import webpush from 'web-push'
import { countUnreadChatCustomers, deletePushSubscription, getLineContact, getOrCreateVapidKeys, listPushSubscriptions } from './database.mjs'

let sendForTests

/** Replaces the real Web Push delivery in tests: (subscription, payloadJson) => Promise<{ statusCode }>. */
export function setPushSenderForTests(sender) {
  sendForTests = sender
}

export async function getVapidKeys() {
  return getOrCreateVapidKeys(() => webpush.generateVAPIDKeys())
}

/** Checks a PushSubscription JSON sent by the browser. */
export function validPushSubscription(value) {
  if (!value || typeof value !== 'object') return false
  const { endpoint, keys } = value
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return false
  try { if (new URL(endpoint).protocol !== 'https:') return false } catch { return false }
  return Boolean(keys && typeof keys.p256dh === 'string' && typeof keys.auth === 'string' && keys.p256dh.length <= 200 && keys.auth.length <= 100)
}

function previewText(message) {
  if (message.type === 'text') return message.text
  if (message.type === 'image') return '📷 ส่งรูปภาพ'
  if (message.type === 'video') return '🎬 ส่งวิดีโอ'
  if (message.type === 'audio') return '🎤 ส่งข้อความเสียง'
  if (message.type === 'sticker') return 'ส่งสติกเกอร์'
  if (message.type === 'location') return `📍 ส่งตำแหน่ง${message.text ? ` ${message.text}` : ''}`
  if (message.type === 'file') return `📎 ส่งไฟล์${message.text ? ` ${message.text}` : ''}`
  return 'ส่งข้อความใหม่'
}

/**
 * Sends one notification per customer (their newest message) to every subscribed device.
 * `contacts` maps LINE user ID to { displayName, pictureUrl }. Never throws.
 */
export async function notifyNewCustomerMessages(messages, contacts = new Map()) {
  const newestByUser = new Map()
  for (const message of messages) {
    if (message.sender !== 'customer' || !message.lineUserId) continue
    const current = newestByUser.get(message.lineUserId)
    newestByUser.set(message.lineUserId, { message: !current || message.timestamp >= current.message.timestamp ? message : current.message, count: (current?.count ?? 0) + 1 })
  }
  if (newestByUser.size === 0) return { sent: 0 }

  try {
    const subscriptions = await listPushSubscriptions()
    if (subscriptions.length === 0) return { sent: 0 }
    const [keys, unread] = await Promise.all([getVapidKeys(), countUnreadChatCustomers().catch(() => 0)])
    const subject = process.env.URL || 'https://sweetie-station.netlify.app'
    let sent = 0
    for (const [lineUserId, { message, count }] of newestByUser) {
      const contact = contacts.get(lineUserId) ?? await getLineContact(lineUserId).catch(() => null)
      const text = previewText(message)
      const payload = JSON.stringify({
        type: 'chat-message',
        lineUserId,
        title: contact?.displayName || 'ลูกค้า LINE',
        body: count > 1 ? `${text} (+${count - 1})` : text,
        icon: contact?.pictureUrl || '/icons/sweetie-v2-192.png',
        url: `/admin/chat/${lineUserId}`,
        unread,
        timestamp: message.timestamp,
      })
      const results = await Promise.allSettled(subscriptions.map((subscription) => sendForTests
        ? sendForTests(subscription, payload)
        : webpush.sendNotification(subscription, payload, {
          TTL: 60 * 60 * 24,
          urgency: 'high',
          vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
        })))
      for (const [index, result] of results.entries()) {
        if (result.status === 'fulfilled') { sent += 1; continue }
        const status = result.reason?.statusCode
        // The browser dropped this subscription (app removed, permission revoked): forget it.
        if (status === 404 || status === 410) await deletePushSubscription(subscriptions[index].endpoint).catch(() => {})
        else console.error('Web Push failed.', status ?? (result.reason instanceof Error ? result.reason.message : result.reason))
      }
    }
    return { sent }
  } catch (error) {
    console.error('Could not send chat notifications.', error instanceof Error ? error.message : error)
    return { sent: 0 }
  }
}

/** Sends one notification to every subscribed device: { type, title, body, url }. Never throws. */
export async function notifyAdmins({ type, title, body, url }) {
  try {
    const subscriptions = await listPushSubscriptions()
    if (subscriptions.length === 0) return { sent: 0 }
    const payload = JSON.stringify({ type, title, body, url, icon: '/icons/sweetie-v2-192.png', timestamp: Date.now() })
    const keys = sendForTests ? null : await getVapidKeys()
    const subject = process.env.URL || 'https://sweetie-station.netlify.app'
    const results = await Promise.allSettled(subscriptions.map((subscription) => sendForTests
      ? sendForTests(subscription, payload)
      : webpush.sendNotification(subscription, payload, { TTL: 60 * 60 * 24, urgency: 'high', vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey } })))
    let sent = 0
    for (const [index, result] of results.entries()) {
      if (result.status === 'fulfilled') { sent += 1; continue }
      const status = result.reason?.statusCode
      if (status === 404 || status === 410) await deletePushSubscription(subscriptions[index].endpoint).catch(() => {})
    }
    return { sent }
  } catch (error) {
    console.error('Could not send a notification.', error instanceof Error ? error.message : error)
    return { sent: 0 }
  }
}

/** Sends a sample notification to one stored device, so the admin can check notifications work. */
export async function sendTestNotification(endpoint) {
  const subscription = (await listPushSubscriptions()).find((item) => item.endpoint === endpoint)
  if (!subscription) return false
  const payload = JSON.stringify({ type: 'test', title: 'Sweetie Station', body: 'การแจ้งเตือนใช้งานได้แล้ว 🎉', url: '/admin/chat' })
  if (sendForTests) { await sendForTests(subscription, payload); return true }
  const keys = await getVapidKeys()
  await webpush.sendNotification(subscription, payload, {
    TTL: 60,
    urgency: 'high',
    vapidDetails: { subject: process.env.URL || 'https://sweetie-station.netlify.app', publicKey: keys.publicKey, privateKey: keys.privateKey },
  })
  return true
}
