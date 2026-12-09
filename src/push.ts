/** Web Push for LINE chat notifications. */

export type PushState = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on'

export function isIos() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
}

function pushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* The app works without notifications. */ })
  })
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.ready
  return registration.pushManager.getSubscription()
}

export async function getPushState(): Promise<PushState> {
  // iPhone and iPad only allow push for apps added to the Home Screen.
  if (isIos() && !isStandalone()) return 'needs-install'
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (Notification.permission !== 'granted') return 'off'
  return (await currentSubscription()) ? 'on' : 'off'
}

function base64UrlToBytes(value: string) {
  const padded = `${value}${'='.repeat((4 - (value.length % 4)) % 4)}`.replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0))
}

async function postPush(body: Record<string, unknown>) {
  const response = await fetch('/api/push', {
    method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
}

/** Asks for permission (must run from a tap) and registers this device. */
export async function enablePush(): Promise<PushState> {
  if (!pushSupported()) return getPushState()
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off'
  const keyResponse = await fetch('/api/push', { credentials: 'include', cache: 'no-store' })
  if (!keyResponse.ok) throw new Error(`HTTP ${keyResponse.status}`)
  const { publicKey } = await keyResponse.json() as { publicKey: string }
  const registration = await navigator.serviceWorker.ready
  let subscription = await registration.pushManager.getSubscription()
  // A subscription made with another key cannot receive our pushes.
  const currentKey = subscription?.options.applicationServerKey
  if (subscription && currentKey && btoa(String.fromCharCode(...new Uint8Array(currentKey))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== publicKey) {
    await subscription.unsubscribe()
    subscription = null
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) })
  await postPush({ action: 'subscribe', subscription: subscription.toJSON() })
  return 'on'
}

export async function disablePush(): Promise<PushState> {
  const subscription = pushSupported() ? await currentSubscription() : null
  if (subscription) {
    await postPush({ action: 'unsubscribe', endpoint: subscription.endpoint }).catch(() => {})
    await subscription.unsubscribe()
  }
  return getPushState()
}

export async function sendTestPush() {
  const subscription = await currentSubscription()
  if (!subscription) throw new Error('Not subscribed')
  await postPush({ action: 'test', endpoint: subscription.endpoint })
}

/** Re-sends an existing subscription so the server keeps it after a browser rotates it. */
export async function resyncPushSubscription() {
  if (!pushSupported() || Notification.permission !== 'granted') return
  const subscription = await currentSubscription().catch(() => null)
  if (subscription) await postPush({ action: 'subscribe', subscription: subscription.toJSON() }).catch(() => {})
}

export function setAppBadge(count: number) {
  const nav = navigator as Navigator & { setAppBadge?: (count?: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
  if (!nav.setAppBadge) return
  void (count > 0 ? nav.setAppBadge(count) : nav.clearAppBadge?.())?.catch(() => {})
}
