import { randomUUID } from 'node:crypto'
import { getSessionSecret, jsonResponse, sessionCookie, createSessionToken, sameOriginRequest } from '../lib/session.mjs'
import { canManageTeam, resolveAdminSession } from '../lib/admin-auth.mjs'
import { getDatabasePool } from '../lib/database.mjs'
import { writeAudit } from '../lib/commerce.mjs'
import { CHANNELS, CHANNEL_DEFINITIONS, META_VERSION, disconnectChannel, getChannelCredentials, getChannelCredentialsPartial, listConnections, probeChannel, recordProbe, saveConnection } from '../lib/channels.mjs'

const PUBLISH_CHANNELS = ['instagram', 'facebook', 'x']

async function graphPost(url, token, params) {
  const body = new URLSearchParams({ ...params, access_token: token })
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.error) throw new Error(data.error?.message || `Social platform returned ${response.status}.`)
  return data
}

async function publishInstagram(credentials, { caption, mediaUrl, kind }) {
  if (!mediaUrl) throw new Error('Instagram requires a public HTTPS image or video URL.')
  const base = `https://graph.instagram.com/${META_VERSION}/${credentials.igUserId}`
  const isVideo = /\.(mp4|mov)(\?|$)/i.test(mediaUrl)
  const container = await graphPost(`${base}/media`, credentials.accessToken, {
    ...(isVideo ? { video_url: mediaUrl, media_type: kind === 'story' ? 'STORIES' : 'REELS' } : { image_url: mediaUrl, ...(kind === 'story' ? { media_type: 'STORIES' } : {}) }),
    ...(kind === 'story' ? {} : { caption }),
  })
  return graphPost(`${base}/media_publish`, credentials.accessToken, { creation_id: container.id })
}

async function publishFacebook(credentials, { caption, mediaUrl, kind }) {
  const base = `https://graph.facebook.com/${META_VERSION}/${credentials.pageId}`
  if (kind === 'story') {
    if (!mediaUrl) throw new Error('Facebook Stories require a public HTTPS image URL.')
    // Page photo stories: upload an unpublished photo first, then attach it to a story.
    const photo = await graphPost(`${base}/photos`, credentials.pageAccessToken, { url: mediaUrl, published: 'false' })
    return graphPost(`${base}/photo_stories`, credentials.pageAccessToken, { photo_id: photo.id })
  }
  if (mediaUrl && !/\.(mp4|mov)(\?|$)/i.test(mediaUrl)) return graphPost(`${base}/photos`, credentials.pageAccessToken, { url: mediaUrl, caption })
  return graphPost(`${base}/feed`, credentials.pageAccessToken, { message: caption, ...(mediaUrl ? { link: mediaUrl } : {}) })
}

async function publishX(credentials, { caption, mediaUrl, kind }) {
  if (kind === 'story') throw new Error('X/Twitter does not support Stories.')
  if (mediaUrl) throw new Error('X media upload is not set up yet; X posts are text-only for now.')
  const response = await fetch('https://api.x.com/2/tweets', {
    method: 'POST',
    headers: { authorization: `Bearer ${credentials.accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ text: caption.slice(0, 280) }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.errors) throw new Error(data.detail || data.title || 'X rejected the post.')
  return data.data ?? data
}

const publishers = { instagram: publishInstagram, facebook: publishFacebook, x: publishX }

async function sendReply(conversation, text) {
  const credentials = await getChannelCredentials(conversation.channel)
  if (!credentials) throw new Error(`${conversation.channel} is not connected. Set it up on the Connections tab.`)
  if (conversation.channel === 'line') {
    const response = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: { authorization: `Bearer ${credentials.channelAccessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ to: conversation.external_customer_id, messages: [{ type: 'text', text }] }),
    })
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(data.message || 'LINE rejected the message.')
    return data.sentMessages?.[0]?.id || ''
  }
  const isFacebook = conversation.channel === 'facebook'
  const url = isFacebook
    ? `https://graph.facebook.com/${META_VERSION}/${credentials.pageId}/messages`
    : `https://graph.instagram.com/${META_VERSION}/${credentials.igUserId}/messages`
  const token = isFacebook ? credentials.pageAccessToken : credentials.accessToken
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ recipient: { id: conversation.external_customer_id }, ...(isFacebook ? { messaging_type: 'RESPONSE' } : {}), message: { text } }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || data.error) throw new Error(data.error?.message || `${conversation.channel} rejected the message.`)
  return data.message_id || ''
}

async function getSocialDashboard(db, conversationId = '') {
  if (conversationId) await db.query('UPDATE social_conversations SET unread_count=0 WHERE id=$1', [conversationId])
  const [connections, conversations, messageResult, recentPosts] = await Promise.all([
    listConnections(),
    db.query(`SELECT c.id,c.channel,c.customer_name AS "customerName",c.customer_avatar_url AS "avatarUrl",c.state,c.last_message_at AS "lastMessageAt",
                     c.unread_count AS "unreadCount",c.assigned_to AS "assignedTo",c.linked_order_id AS "linkedOrderId",m.body AS "lastMessage"
                FROM social_conversations c LEFT JOIN LATERAL (SELECT body FROM social_messages WHERE conversation_id=c.id ORDER BY created_at DESC LIMIT 1) m ON TRUE
               ORDER BY c.last_message_at DESC LIMIT 150`),
    conversationId ? db.query(`SELECT id,direction,body,delivery_state AS "deliveryState",created_at AS "createdAt" FROM social_messages WHERE conversation_id=$1 ORDER BY created_at LIMIT 500`, [conversationId]) : Promise.resolve({ rows: [] }),
    db.query(`SELECT p.id,p.caption,p.media_url AS "mediaUrl",p.post_kind AS kind,p.created_at AS "createdAt",
                     COALESCE(json_agg(json_build_object('channel',t.channel,'state',t.state,'error',t.error_message)) FILTER (WHERE t.id IS NOT NULL),'[]') AS targets
                FROM social_posts p LEFT JOIN social_post_targets t ON t.post_id=p.id GROUP BY p.id ORDER BY p.created_at DESC LIMIT 20`),
  ])
  return {
    channels: connections.map(({ channel, label, accountName, connectionState, lastError }) => ({ channel, label, accountName, connectionState, lastError })),
    conversations: conversations.rows,
    selectedConversationId: conversationId,
    messages: messageResult.rows,
    posts: recentPosts.rows,
  }
}

export default async function handler(request) {
  const user = await resolveAdminSession(request)
  if (!user) return jsonResponse(401, { error: 'Please sign in.' })
  const secret = getSessionSecret()
  const token = createSessionToken(user.email, secret, Date.now(), user.id === 'legacy' ? {} : { userId: user.id, role: user.role })
  const headers = { 'set-cookie': sessionCookie(request, token) }
  const db = getDatabasePool()
  const actorId = user.id === 'legacy' ? null : user.id

  if (request.method === 'GET') {
    const url = new URL(request.url)
    try {
      if (url.searchParams.get('view') === 'connections') {
        if (!canManageTeam(user)) return jsonResponse(403, { error: 'Only owner/admin can manage connections.' }, headers)
        return jsonResponse(200, { connections: await listConnections(), webhooks: { meta: `${url.origin}/api/meta-webhook`, line: `${url.origin}/api/line-webhook` } }, headers)
      }
      return jsonResponse(200, await getSocialDashboard(db, url.searchParams.get('conversation') || ''), headers)
    } catch {
      return jsonResponse(503, { error: 'Social tables are not initialized yet. Apply the database migrations first.' }, headers)
    }
  }
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'GET, POST' })
  if (!sameOriginRequest(request)) return jsonResponse(403, { error: 'Requests must come from this site.' }, headers)
  let body
  try { body = await request.json() } catch { return jsonResponse(400, { error: 'Invalid social request.' }, headers) }

  try {
    if (['save_connection', 'test_connection', 'disconnect'].includes(body?.action)) {
      if (!canManageTeam(user)) return jsonResponse(403, { error: 'Only owner/admin can manage connections.' }, headers)
      const channel = String(body.channel || '')
      if (!CHANNELS.includes(channel)) return jsonResponse(400, { error: 'Unsupported channel.' }, headers)
      if (body.action === 'disconnect') {
        await disconnectChannel(channel)
        await writeAudit({ user, action: 'disconnect', entityType: 'channel_connection', entityId: channel })
        return jsonResponse(200, { connections: await listConnections() }, headers)
      }
      if (body.action === 'save_connection') {
        const keys = await saveConnection(channel, body.credentials, actorId)
        // Never write secrets into the audit log: only the field names that changed.
        await writeAudit({ user, action: 'update_credentials', entityType: 'channel_connection', entityId: channel, afterData: { fields: keys } })
      }
      const credentials = await getChannelCredentials(channel)
      if (!credentials) {
        const partial = await getChannelCredentialsPartial(channel)
        const missing = CHANNEL_DEFINITIONS[channel].fields.filter((field) => !field.optional && !partial[field.key]).map((field) => field.label)
        return jsonResponse(200, { connections: await listConnections(), test: { ok: false, error: `Missing: ${missing.join(', ')}` } }, headers)
      }
      let test
      try {
        const outcome = await probeChannel(channel, credentials)
        await recordProbe(channel, outcome)
        test = { ok: true, accountName: outcome.accountName }
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Connection test failed.'
        await recordProbe(channel, { error: message })
        test = { ok: false, error: message }
      }
      return jsonResponse(200, { connections: await listConnections(), test }, headers)
    }

    if (body?.action === 'publish') {
      const caption = String(body.caption ?? '').trim().slice(0, 2200)
      const mediaUrl = String(body.mediaUrl ?? '').trim()
      const kind = body.kind === 'story' ? 'story' : 'feed'
      const channels = [...new Set(Array.isArray(body.channels) ? body.channels.filter((channel) => PUBLISH_CHANNELS.includes(channel)) : [])]
      if (!channels.length) return jsonResponse(400, { error: 'Select at least one channel.' }, headers)
      if (!caption && !mediaUrl) return jsonResponse(400, { error: 'Add a caption or a media URL.' }, headers)
      if (mediaUrl && !/^https:\/\//i.test(mediaUrl)) return jsonResponse(400, { error: 'Media URL must use HTTPS.' }, headers)
      const postId = randomUUID()
      await db.query('INSERT INTO social_posts (id,caption,media_url,post_kind,created_by,created_at) VALUES ($1,$2,$3,$4,$5,$6)', [postId, caption, mediaUrl, kind, actorId, Date.now()])
      const results = []
      for (const channel of channels) {
        let state = 'published'
        let externalPostId = ''
        let errorMessage = ''
        try {
          const credentials = await getChannelCredentials(channel)
          if (!credentials) throw new Error(`${CHANNEL_DEFINITIONS[channel].label} is not connected yet.`)
          const published = await publishers[channel](credentials, { caption, mediaUrl, kind })
          externalPostId = String(published.id || published.post_id || '')
        } catch (error) {
          state = /does not support Stories/i.test(error.message) ? 'unsupported' : 'failed'
          errorMessage = String(error.message || 'Publishing failed.').slice(0, 1000)
        }
        await db.query('INSERT INTO social_post_targets (id,post_id,channel,state,external_post_id,error_message,published_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [randomUUID(), postId, channel, state, externalPostId, errorMessage, state === 'published' ? Date.now() : null])
        results.push({ channel, state, externalPostId, error: errorMessage })
      }
      await writeAudit({ user, action: 'publish', entityType: 'social_post', entityId: postId, afterData: { kind, caption, mediaUrl, results } })
      return jsonResponse(200, { postId, results }, headers)
    }

    if (body?.action === 'reply') {
      const text = String(body.text ?? '').trim().slice(0, 2000)
      const conversationId = String(body.conversationId ?? '')
      if (!text || !conversationId) return jsonResponse(400, { error: 'Choose a conversation and type a message.' }, headers)
      const conversation = (await db.query('SELECT * FROM social_conversations WHERE id=$1', [conversationId])).rows[0]
      if (!conversation) return jsonResponse(404, { error: 'Conversation not found.' }, headers)
      const externalMessageId = await sendReply(conversation, text)
      const now = Date.now()
      await db.query(`INSERT INTO social_messages (id,conversation_id,external_message_id,direction,body,delivery_state,sent_by,created_at) VALUES ($1,$2,$3,'outbound',$4,'sent',$5,$6)`, [randomUUID(), conversationId, externalMessageId, text, actorId, now])
      await db.query('UPDATE social_conversations SET last_message_at=$1,updated_at=$1 WHERE id=$2', [now, conversationId])
      await writeAudit({ user, action: 'send_message', entityType: 'social_conversation', entityId: conversationId, afterData: { channel: conversation.channel, text } })
      return jsonResponse(200, { ok: true }, headers)
    }

    if (body?.action === 'set_state') {
      const state = ['open', 'pending', 'closed'].includes(body.state) ? body.state : null
      if (!state) return jsonResponse(400, { error: 'Invalid conversation state.' }, headers)
      await db.query('UPDATE social_conversations SET state=$1,updated_at=$2 WHERE id=$3', [state, Date.now(), String(body.conversationId || '')])
      await writeAudit({ user, action: 'set_state', entityType: 'social_conversation', entityId: String(body.conversationId || ''), afterData: { state } })
      return jsonResponse(200, { ok: true }, headers)
    }

    return jsonResponse(400, { error: 'Unsupported social action.' }, headers)
  } catch (error) {
    return jsonResponse(400, { error: error instanceof Error ? error.message : 'Could not process the social request.' }, headers)
  }
}
