// Sweetie Station service worker: LINE chat notifications only (no offline caching).
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

async function tellClients(message) {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  for (const client of windows) client.postMessage(message)
  return windows
}

self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch { data = { body: event.data ? event.data.text() : '' } }
  event.waitUntil((async () => {
    await tellClients({ type: 'chat-push', lineUserId: data.lineUserId || '', unread: data.unread })
    if (typeof data.unread === 'number' && self.navigator.setAppBadge) {
      try { await (data.unread > 0 ? self.navigator.setAppBadge(data.unread) : self.navigator.clearAppBadge()) } catch { /* Badges are optional. */ }
    }
    // Browsers require a visible notification for every push.
    await self.registration.showNotification(data.title || 'Sweetie Station', {
      body: data.body || 'มีข้อความใหม่',
      icon: data.icon || '/icons/sweetie-v2-192.png',
      badge: '/icons/sweetie-v2-192.png',
      tag: data.lineUserId ? `chat-${data.lineUserId}` : 'chat',
      renotify: true,
      timestamp: data.timestamp || Date.now(),
      data: { url: data.url || '/admin/chat' },
    })
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/admin/chat', self.location.origin).href
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const client = windows.find((item) => new URL(item.url).origin === self.location.origin)
    if (client) {
      await client.focus()
      // The app routes in place, so the open screen keeps its state.
      client.postMessage({ type: 'open-url', url: new URL(url).pathname })
      return
    }
    await self.clients.openWindow(url)
  })())
})
