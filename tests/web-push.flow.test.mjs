import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import { createMemoryDatabaseAdapter } from './helpers/memory-database.mjs'

const environmentKeys = ['SWEETIE_ADMIN_USERNAME', 'SWEETIE_ADMIN_PASSWORD', 'SWEETIE_SESSION_SECRET', 'LINE_CHANNEL_SECRET', 'LINE_CHANNEL_ACCESS_TOKEN']
const previousEnvironment = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]))
process.env.SWEETIE_ADMIN_USERNAME = 'qa-admin'
process.env.SWEETIE_ADMIN_PASSWORD = 'qa-password'
process.env.SWEETIE_SESSION_SECRET = 'synthetic-session-secret'
process.env.LINE_CHANNEL_SECRET = 'synthetic-channel-secret'
process.env.LINE_CHANNEL_ACCESS_TOKEN = 'synthetic-token'

const database = createMemoryDatabaseAdapter()
const [{ default: pushHandler }, { default: webhookHandler }, { createSessionToken }, { setDatabaseAdapterForTests }, { setPushSenderForTests }] = await Promise.all([
  import('../netlify/functions/push.mjs'),
  import('../netlify/functions/line-webhook.mjs'),
  import('../netlify/lib/session.mjs'),
  import('../netlify/lib/database.mjs'),
  import('../netlify/lib/push.mjs'),
])
setDatabaseAdapterForTests(database)
const cookie = `sweetie_session=${createSessionToken('qa-admin', process.env.SWEETIE_SESSION_SECRET)}`
const origin = 'https://synthetic.local'
const userId = `U${'d'.repeat(32)}`
const subscription = { endpoint: 'https://push.example.test/device-1', keys: { p256dh: 'p'.repeat(87), auth: 'a'.repeat(22) } }
const gone = { endpoint: 'https://push.example.test/device-gone', keys: { p256dh: 'q'.repeat(87), auth: 'b'.repeat(22) } }

const pushPost = (payload) => pushHandler(new Request(`${origin}/api/push`, { method: 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, body: JSON.stringify(payload) }))
function webhook(events) {
  const body = JSON.stringify({ events })
  const signature = createHmac('sha256', process.env.LINE_CHANNEL_SECRET).update(body).digest('base64')
  return webhookHandler(new Request(`${origin}/api/line-webhook`, { method: 'POST', headers: { 'x-line-signature': signature }, body }))
}

test('admin gets a stable VAPID key and can subscribe and unsubscribe a device', async () => {
  assert.equal((await pushHandler(new Request(`${origin}/api/push`))).status, 401)
  const first = await (await pushHandler(new Request(`${origin}/api/push`, { headers: { cookie } }))).json()
  const second = await (await pushHandler(new Request(`${origin}/api/push`, { headers: { cookie } }))).json()
  assert.match(first.publicKey, /^[A-Za-z0-9_-]{80,}$/)
  assert.equal(first.publicKey, second.publicKey)

  assert.equal((await pushPost({ action: 'subscribe', subscription: { endpoint: 'http://insecure.test', keys: subscription.keys } })).status, 400)
  assert.equal((await pushPost({ action: 'subscribe', subscription })).status, 200)
  assert.equal((await pushPost({ action: 'subscribe', subscription })).status, 200)
  assert.equal((await database.listPushSubscriptions()).length, 1)
  assert.equal((await pushPost({ action: 'unsubscribe', endpoint: subscription.endpoint })).status, 200)
  assert.equal((await database.listPushSubscriptions()).length, 0)
})

test('a new customer message notifies every device once and drops expired devices', async () => {
  await database.savePushSubscription(subscription)
  await database.savePushSubscription(gone)
  await database.upsertLineContact({ lineUserId: userId, displayName: 'Pound 🐻', pictureUrl: 'https://profile.line-scdn.net/p.jpg' })
  const sent = []
  setPushSenderForTests(async (target, payload) => {
    if (target.endpoint === gone.endpoint) throw Object.assign(new Error('Gone'), { statusCode: 410 })
    sent.push(JSON.parse(payload))
    return { statusCode: 201 }
  })
  const realFetch = globalThis.fetch
  globalThis.fetch = async () => new Response('{}', { status: 404 }) // LINE profile lookup fails; the stored contact is used.
  try {
    const events = [
      { type: 'message', timestamp: 100, source: { type: 'user', userId }, message: { id: '9001', type: 'text', text: 'สนใจค่ะ' } },
      { type: 'message', timestamp: 101, source: { type: 'user', userId }, message: { id: '9002', type: 'sticker', packageId: '1', stickerId: '2' } },
    ]
    assert.equal((await webhook(events)).status, 200)
    assert.equal(sent.length, 1)
    assert.deepEqual({ title: sent[0].title, body: sent[0].body, url: sent[0].url, unread: sent[0].unread }, { title: 'Pound 🐻', body: 'ส่งสติกเกอร์ (+1)', url: `/admin/chat/${userId}`, unread: 1 })
    assert.deepEqual((await database.listPushSubscriptions()).map((item) => item.endpoint), [subscription.endpoint])

    // LINE redelivering the same events must not notify again.
    assert.equal((await webhook(events)).status, 200)
    assert.equal(sent.length, 1)

    assert.equal((await pushPost({ action: 'test', endpoint: subscription.endpoint })).status, 200)
    assert.equal(sent.at(-1).type, 'test')
    assert.equal((await pushPost({ action: 'test', endpoint: gone.endpoint })).status, 404)
  } finally {
    globalThis.fetch = realFetch
    setPushSenderForTests(undefined)
  }
})

test.after(() => {
  setDatabaseAdapterForTests(null)
  for (const [key, value] of Object.entries(previousEnvironment)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})
