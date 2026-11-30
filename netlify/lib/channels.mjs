import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { getDatabasePool } from './database.mjs'

export const META_VERSION = process.env.META_GRAPH_API_VERSION || 'v24.0'

// Fields each connector needs. `secret` fields are never sent back to the browser.
export const CHANNEL_DEFINITIONS = {
  facebook: {
    label: 'Facebook Page',
    fields: [
      { key: 'pageId', label: 'Page ID', secret: false, env: 'META_PAGE_ID' },
      { key: 'pageAccessToken', label: 'Page access token', secret: true, env: 'META_PAGE_ACCESS_TOKEN' },
      { key: 'appSecret', label: 'Meta app secret (webhook signature)', secret: true, env: 'META_APP_SECRET', optional: true },
      { key: 'webhookVerifyToken', label: 'Webhook verify token', secret: true, env: 'META_WEBHOOK_VERIFY_TOKEN', optional: true },
    ],
  },
  instagram: {
    label: 'Instagram Business',
    fields: [
      { key: 'igUserId', label: 'Instagram user ID', secret: false, env: 'META_IG_USER_ID' },
      { key: 'accessToken', label: 'Instagram access token', secret: true, env: 'META_IG_ACCESS_TOKEN' },
    ],
  },
  x: {
    label: 'X (Twitter)',
    fields: [
      { key: 'accessToken', label: 'OAuth 2.0 user access token (tweet.write)', secret: true, env: 'X_USER_ACCESS_TOKEN' },
    ],
  },
  line: {
    label: 'LINE Official Account',
    fields: [
      { key: 'channelSecret', label: 'Channel secret', secret: true, env: 'LINE_CHANNEL_SECRET' },
      { key: 'channelAccessToken', label: 'Channel access token', secret: true, env: 'LINE_CHANNEL_ACCESS_TOKEN' },
    ],
  },
}

export const CHANNELS = Object.keys(CHANNEL_DEFINITIONS)

function encryptionKey() {
  const material = process.env.CHANNEL_CREDENTIALS_KEY || process.env.SWEETIE_SESSION_SECRET || ''
  if (!material) throw new Error('SWEETIE_SESSION_SECRET is required to store channel credentials.')
  return createHash('sha256').update(`sweetie-channel-credentials:${material}`).digest()
}

export function encryptCredentials(value) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`
}

export function decryptCredentials(payload) {
  if (!payload) return {}
  const [version, iv, tag, data] = String(payload).split('.')
  if (version !== 'v1' || !iv || !tag || !data) return {}
  try {
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'))
    decipher.setAuthTag(Buffer.from(tag, 'base64url'))
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8'))
  } catch {
    return {}
  }
}

function environmentCredentials(channel) {
  const definition = CHANNEL_DEFINITIONS[channel]
  return Object.fromEntries(definition.fields.map((field) => [field.key, process.env[field.env] || '']).filter(([, value]) => value))
}

function isComplete(channel, credentials) {
  return CHANNEL_DEFINITIONS[channel].fields.every((field) => field.optional || Boolean(credentials[field.key]))
}

async function readChannelRow(channel) {
  try {
    const result = await getDatabasePool().query('SELECT * FROM social_channels WHERE channel=$1 LIMIT 1', [channel])
    return result.rows[0] ?? null
  } catch {
    return null
  }
}

// Credentials saved in the Connections page win; environment variables remain a fallback.
export async function getChannelCredentials(channel) {
  if (!CHANNEL_DEFINITIONS[channel]) return null
  const row = await readChannelRow(channel)
  const saved = decryptCredentials(row?.credentials_encrypted)
  const merged = { ...environmentCredentials(channel), ...Object.fromEntries(Object.entries(saved).filter(([, value]) => value)) }
  return isComplete(channel, merged) ? merged : null
}

export async function getChannelCredentialsPartial(channel) {
  const row = await readChannelRow(channel)
  return { ...environmentCredentials(channel), ...decryptCredentials(row?.credentials_encrypted) }
}

function mask(value) {
  const text = String(value || '')
  if (!text) return ''
  return text.length <= 8 ? '••••' : `${text.slice(0, 4)}••••${text.slice(-4)}`
}

export async function listConnections() {
  const result = await getDatabasePool().query('SELECT * FROM social_channels')
  const rows = new Map(result.rows.map((row) => [row.channel, row]))
  return CHANNELS.map((channel) => {
    const definition = CHANNEL_DEFINITIONS[channel]
    const row = rows.get(channel)
    const saved = decryptCredentials(row?.credentials_encrypted)
    const env = environmentCredentials(channel)
    const merged = { ...env, ...Object.fromEntries(Object.entries(saved).filter(([, value]) => value)) }
    const complete = isComplete(channel, merged)
    return {
      channel,
      label: definition.label,
      accountName: row?.account_name || '',
      connectionState: !complete ? 'not_connected' : row?.connection_state === 'error' ? 'error' : row?.connection_state === 'connected' ? 'connected' : 'needs_setup',
      lastError: row?.last_error || '',
      connectedAt: row?.connected_at ? Number(row.connected_at) : null,
      source: Object.keys(saved).length ? 'settings' : Object.keys(env).length ? 'environment' : 'none',
      fields: definition.fields.map((field) => ({
        key: field.key,
        label: field.label,
        secret: field.secret,
        optional: Boolean(field.optional),
        hasValue: Boolean(merged[field.key]),
        preview: field.secret ? mask(merged[field.key]) : String(merged[field.key] || ''),
      })),
    }
  })
}

async function readJson(response) {
  return response.json().catch(() => ({}))
}

// Calls a cheap read-only endpoint on each platform to prove the credentials work.
export async function probeChannel(channel, credentials, fetchImpl = fetch) {
  if (channel === 'facebook') {
    const response = await fetchImpl(`https://graph.facebook.com/${META_VERSION}/${encodeURIComponent(credentials.pageId)}?fields=name&access_token=${encodeURIComponent(credentials.pageAccessToken)}`)
    const data = await readJson(response)
    if (!response.ok || data.error) throw new Error(data.error?.message || `Facebook returned ${response.status}.`)
    return { accountName: data.name || credentials.pageId, externalAccountId: credentials.pageId }
  }
  if (channel === 'instagram') {
    const response = await fetchImpl(`https://graph.instagram.com/${META_VERSION}/me?fields=user_id,username&access_token=${encodeURIComponent(credentials.accessToken)}`)
    const data = await readJson(response)
    if (!response.ok || data.error) throw new Error(data.error?.message || `Instagram returned ${response.status}.`)
    return { accountName: data.username ? `@${data.username}` : credentials.igUserId, externalAccountId: String(data.user_id || credentials.igUserId) }
  }
  if (channel === 'x') {
    const response = await fetchImpl('https://api.x.com/2/users/me', { headers: { authorization: `Bearer ${credentials.accessToken}` } })
    const data = await readJson(response)
    if (!response.ok || data.errors) throw new Error(data.detail || data.title || `X returned ${response.status}.`)
    return { accountName: data.data?.username ? `@${data.data.username}` : 'X account', externalAccountId: String(data.data?.id || '') }
  }
  if (channel === 'line') {
    const response = await fetchImpl('https://api.line.me/v2/bot/info', { headers: { authorization: `Bearer ${credentials.channelAccessToken}` } })
    const data = await readJson(response)
    if (!response.ok) throw new Error(data.message || `LINE returned ${response.status}.`)
    return { accountName: data.displayName || data.basicId || 'LINE OA', externalAccountId: String(data.userId || '') }
  }
  throw new Error('Unsupported channel.')
}

export async function saveConnection(channel, input, userId) {
  const definition = CHANNEL_DEFINITIONS[channel]
  if (!definition) throw new Error('Unsupported channel.')
  const db = getDatabasePool()
  const row = await readChannelRow(channel)
  const current = decryptCredentials(row?.credentials_encrypted)
  const next = { ...current }
  for (const field of definition.fields) {
    if (!(field.key in (input ?? {}))) continue
    const value = String(input[field.key] ?? '').trim().slice(0, 2000)
    // Blank secret inputs keep the stored value; non-secret blanks clear it.
    if (value) next[field.key] = value
    else if (!field.secret) delete next[field.key]
  }
  const now = Date.now()
  await db.query(
    `INSERT INTO social_channels (id,channel,credentials_encrypted,connection_state,updated_by,updated_at)
     VALUES ($1,$1,$2,'needs_setup',$3,$4)
     ON CONFLICT (channel) DO UPDATE SET credentials_encrypted=EXCLUDED.credentials_encrypted,connection_state='needs_setup',last_error='',updated_by=EXCLUDED.updated_by,updated_at=EXCLUDED.updated_at`,
    [channel, encryptCredentials(next), userId, now],
  )
  return Object.keys(next)
}

export async function recordProbe(channel, outcome) {
  const now = Date.now()
  await getDatabasePool().query(
    `INSERT INTO social_channels (id,channel,account_name,external_account_id,connection_state,last_error,connected_at,updated_at)
     VALUES ($1,$1,$2,$3,$4,$5,$6,$7)
     ON CONFLICT (channel) DO UPDATE SET account_name=EXCLUDED.account_name,external_account_id=EXCLUDED.external_account_id,
       connection_state=EXCLUDED.connection_state,last_error=EXCLUDED.last_error,
       connected_at=COALESCE(EXCLUDED.connected_at,social_channels.connected_at),updated_at=EXCLUDED.updated_at`,
    [channel, outcome.accountName || '', outcome.externalAccountId || '', outcome.error ? 'error' : 'connected', String(outcome.error || '').slice(0, 1000), outcome.error ? null : now, now],
  )
}

export async function disconnectChannel(channel) {
  await getDatabasePool().query(
    `UPDATE social_channels SET credentials_encrypted='',connection_state='not_connected',account_name='',external_account_id='',last_error='',updated_at=$2 WHERE channel=$1`,
    [channel, Date.now()],
  )
}
