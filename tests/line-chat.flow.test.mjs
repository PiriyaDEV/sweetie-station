import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import { createMemoryDatabaseAdapter } from './helpers/memory-database.mjs'
import { messagesFromEvents, unsentMessageIdsFromEvents, pushLineMessages } from '../netlify/lib/line.mjs'

const environmentKeys = ['SWEETIE_ADMIN_USERNAME', 'SWEETIE_ADMIN_PASSWORD', 'SWEETIE_SESSION_SECRET', 'LINE_CHANNEL_SECRET', 'LINE_CHANNEL_ACCESS_TOKEN']
const previousEnvironment = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]))
process.env.SWEETIE_ADMIN_USERNAME = 'qa-admin'
process.env.SWEETIE_ADMIN_PASSWORD = 'qa-password'
process.env.SWEETIE_SESSION_SECRET = 'synthetic-session-secret'
process.env.LINE_CHANNEL_SECRET = 'synthetic-channel-secret'
process.env.LINE_CHANNEL_ACCESS_TOKEN = 'synthetic-token'

const database = createMemoryDatabaseAdapter()
const [{ default: chatHandler }, { default: webhookHandler }, { createSessionToken }, { setDatabaseAdapterForTests }] = await Promise.all([
  import('../netlify/functions/line-chat.mjs'),
  import('../netlify/functions/line-webhook.mjs'),
  import('../netlify/lib/session.mjs'),
  import('../netlify/lib/database.mjs'),
])
setDatabaseAdapterForTests(database)
const cookie = `sweetie_session=${createSessionToken('qa-admin', process.env.SWEETIE_SESSION_SECRET)}`
const userId = `U${'c'.repeat(32)}`
const origin = 'https://synthetic.local'

function webhook(events) {
  const body = JSON.stringify({ events })
  const signature = createHmac('sha256', process.env.LINE_CHANNEL_SECRET).update(body).digest('base64')
  return webhookHandler(new Request(`${origin}/api/line-webhook`, { method: 'POST', headers: { 'x-line-signature': signature }, body }))
}
const chatGet = (query = '') => chatHandler(new Request(`${origin}/api/line-chat${query}`, { headers: { cookie } }))
const chatPost = (payload, headers = { cookie, origin }) => chatHandler(new Request(`${origin}/api/line-chat`, { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(payload) }))

test('reads customer text, sticker and image messages from 1:1 chats only', () => {
  const messages = messagesFromEvents([
    { type: 'message', timestamp: 10, source: { type: 'user', userId }, message: { id: '1', type: 'text', text: 'สนใจค่ะ' } },
    { type: 'message', timestamp: 11, source: { type: 'user', userId }, message: { id: '2', type: 'sticker', packageId: '446', stickerId: '1988' } },
    { type: 'message', timestamp: 12, source: { type: 'user', userId }, message: { id: '3', type: 'image', contentProvider: { type: 'line' } } },
    { type: 'message', timestamp: 13, source: { type: 'group', groupId: 'C1', userId }, message: { id: '4', type: 'text', text: 'group' } },
    { type: 'follow', timestamp: 14, source: { type: 'user', userId } },
  ])
  assert.deepEqual(messages.map((message) => [message.messageId, message.type, message.text]), [['1', 'text', 'สนใจค่ะ'], ['2', 'sticker', ''], ['3', 'image', '']])
  assert.deepEqual(messages[1].payload, { packageId: '446', stickerId: '1988' })
  assert.deepEqual(unsentMessageIdsFromEvents([{ type: 'unsend', unsend: { messageId: '9' } }]), ['9'])
})

test('push sends a retry key and treats a 409 duplicate as already delivered', async () => {
  const calls = []
  const ok = async (url, options) => { calls.push({ url, options }); return new Response(JSON.stringify({ sentMessages: [{ id: '77' }] })) }
  assert.deepEqual(await pushLineMessages(userId, [{ type: 'text', text: 'hi' }], 'tok', 'key-1', ok), { sentMessageIds: ['77'] })
  assert.equal(calls[0].options.headers['x-line-retry-key'], 'key-1')
  assert.deepEqual(await pushLineMessages(userId, [], 'tok', 'key-1', async () => new Response('{}', { status: 409 })), { sentMessageIds: [] })
  await assert.rejects(pushLineMessages(userId, [], 'tok', 'key-2', async () => new Response('{"message":"bad"}', { status: 400 })), /bad/)
})

test('webhook stores messages, inbox counts unread, reply is pushed and stored once', async () => {
  const realFetch = globalThis.fetch
  const pushes = []
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/v2/bot/profile/')) return new Response(JSON.stringify({ displayName: 'Synthetic Mali', pictureUrl: '' }))
    if (String(url).endsWith('/v2/bot/message/push')) { pushes.push(JSON.parse(options.body)); return new Response(JSON.stringify({ sentMessages: [{ id: '900' }] })) }
    throw new Error(`Unexpected fetch ${url}`)
  }
  try {
    assert.equal((await webhook([
      { type: 'message', timestamp: 1000, source: { type: 'user', userId }, message: { id: '101', type: 'text', text: 'ขอสั่ง 2 ชิ้นค่ะ' } },
      { type: 'message', timestamp: 1001, source: { type: 'user', userId }, message: { id: '102', type: 'text', text: 'ส่งฟรีไหมคะ' } },
    ])).status, 200)
    // LINE redelivers the same event: it must not be stored twice.
    await webhook([{ type: 'message', timestamp: 1000, source: { type: 'user', userId }, message: { id: '101', type: 'text', text: 'ขอสั่ง 2 ชิ้นค่ะ' } }])

    const inbox = await (await chatGet()).json()
    assert.equal(inbox.threads.length, 1)
    assert.equal(inbox.threads[0].displayName, 'Synthetic Mali')
    assert.equal(inbox.threads[0].unreadCount, 2)
    assert.equal(inbox.threads[0].lastMessage.text, 'ส่งฟรีไหมคะ')

    assert.equal((await chatPost({ action: 'send', userId, text: 'ได้เลยค่ะ' }, { cookie })).status, 403)
    const clientId = '0b7c3b0e-9d6a-4c43-9f5e-2b1b7c1f0a11'
    const sent = await chatPost({ action: 'send', userId, text: '  ได้เลยค่ะ  ', clientId })
    assert.equal(sent.status, 201)
    assert.deepEqual(pushes[0], { to: userId, messages: [{ type: 'text', text: 'ได้เลยค่ะ' }] })
    await chatPost({ action: 'send', userId, text: 'ได้เลยค่ะ', clientId })

    const thread = await (await chatGet(`?userId=${userId}`)).json()
    assert.deepEqual(thread.messages.map((message) => [message.sender, message.text]), [['customer', 'ขอสั่ง 2 ชิ้นค่ะ'], ['customer', 'ส่งฟรีไหมคะ'], ['admin', 'ได้เลยค่ะ']])
    assert.equal(thread.contact.displayName, 'Synthetic Mali')
    assert.equal((await (await chatGet()).json()).threads[0].unreadCount, 0)

    assert.equal((await chatPost({ action: 'send', userId: 'bad', text: 'x' })).status, 400)
    assert.equal((await chatPost({ action: 'send', userId, text: '   ' })).status, 400)
    assert.equal((await chatHandler(new Request(`${origin}/api/line-chat`))).status, 401)
  } finally {
    globalThis.fetch = realFetch
  }
})

test('reading a chat in the app marks it read in LINE OA once, with the newest read token', async () => {
  const realFetch = globalThis.fetch
  const reads = []
  const other = `U${'d'.repeat(32)}`
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes('/v2/bot/profile/')) return new Response(JSON.stringify({ displayName: 'Synthetic Noon', pictureUrl: '' }))
    if (String(url).endsWith('/v2/bot/chat/markAsRead')) { reads.push(JSON.parse(options.body)); return new Response('{}') }
    throw new Error(`Unexpected fetch ${url}`)
  }
  try {
    await webhook([
      { type: 'message', timestamp: 5000, source: { type: 'user', userId: other }, message: { id: '201', type: 'text', text: 'สวัสดีค่ะ', markAsReadToken: 'token-201' } },
      { type: 'message', timestamp: 5001, source: { type: 'user', userId: other }, message: { id: '202', type: 'sticker', packageId: '1', stickerId: '2', markAsReadToken: 'token-202' } },
    ])
    // Viewing messages does not mark anything read.
    await chatGet(`?userId=${other}`)
    assert.equal(reads.length, 0)

    const read = await (await chatPost({ action: 'read', userId: other, readAt: 5001 })).json()
    assert.equal(read.lineSynced, true)
    assert.deepEqual(reads, [{ markAsReadToken: 'token-202' }])

    // Nothing new: LINE is not called again.
    await chatPost({ action: 'read', userId: other, readAt: 5001 })
    assert.equal(reads.length, 1)

    // LINE failing does not stop the app from saving the read.
    globalThis.fetch = async (url) => String(url).endsWith('/v2/bot/chat/markAsRead') ? new Response('{}', { status: 403 }) : new Response(JSON.stringify({ displayName: 'Synthetic Noon' }))
    await webhook([{ type: 'message', timestamp: 6000, source: { type: 'user', userId: other }, message: { id: '203', type: 'text', text: 'อยู่ไหมคะ', markAsReadToken: 'token-203' } }])
    const failed = await chatPost({ action: 'read', userId: other, readAt: 6000 })
    assert.equal(failed.status, 200)
    assert.equal((await failed.json()).lineSynced, false)
    assert.equal((await (await chatGet()).json()).threads.find((thread) => thread.lineUserId === other).unreadCount, 0)
  } finally {
    globalThis.fetch = realFetch
  }
})

test.after(() => {
  setDatabaseAdapterForTests(null)
  for (const [key, value] of Object.entries(previousEnvironment)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})
