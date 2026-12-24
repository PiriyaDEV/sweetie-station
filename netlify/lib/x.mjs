import { createHash, randomBytes } from 'node:crypto'
import { deleteSocialSetting, readSocialSetting, writeSocialSetting } from './database.mjs'
import { SocialError } from './social-error.mjs'

// X API v2 with OAuth 2.0 (PKCE). New X apps can no longer use OAuth 1.0a keys.
const API = 'https://api.x.com/2'
const SCOPES = 'tweet.read tweet.write users.read media offline.access'
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

/** Posting through the paid X API is off unless X_API_POSTING=1; the normal way is the free queue that the post-to-x skill works through. */
export function xConfigured() {
  return process.env.X_API_POSTING === '1' && Boolean(process.env.X_CLIENT_ID && process.env.X_CLIENT_SECRET)
}

export async function xAccount() {
  const connection = await readSocialSetting('x')
  return connection ? { username: connection.username ?? '' } : null
}

export async function startXConnection(redirectUri) {
  if (!xConfigured()) throw new SocialError('x_not_set', { status: 503 })
  const state = randomBytes(24).toString('base64url')
  const verifier = randomBytes(48).toString('base64url')
  await writeSocialSetting('x-oauth', { state, verifier, redirectUri, createdAt: Date.now() })
  const url = new URL('https://x.com/i/oauth2/authorize')
  url.search = new URLSearchParams({
    response_type: 'code', client_id: process.env.X_CLIENT_ID, redirect_uri: redirectUri, scope: SCOPES, state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  }).toString().replace(/\+/g, '%20')
  return { url: url.toString(), state }
}

async function requestToken(params) {
  let response
  try {
    response = await fetch(`${API}/oauth2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: `Basic ${Buffer.from(`${process.env.X_CLIENT_ID}:${process.env.X_CLIENT_SECRET}`).toString('base64')}` },
      body: new URLSearchParams(params).toString(),
      signal: AbortSignal.timeout(9_000),
    })
  } catch { throw new SocialError('x_failed') }
  const body = await response.json().catch(() => ({}))
  if (!response.ok || !body.access_token) throw new SocialError(response.status === 400 || response.status === 401 ? 'x_not_connected' : 'x_failed', { detail: String(body.error_description ?? '').slice(0, 300) })
  return { accessToken: body.access_token, refreshToken: body.refresh_token ?? params.refresh_token ?? '', expiresAt: Date.now() + Number(body.expires_in || 0) * 1000 }
}

export async function finishXConnection(code, state) {
  const pending = await readSocialSetting('x-oauth')
  if (!pending || pending.state !== state || Date.now() - pending.createdAt > 10 * 60_000) throw new SocialError('x_not_connected', { status: 400 })
  await deleteSocialSetting('x-oauth')
  const tokens = await requestToken({ grant_type: 'authorization_code', code, redirect_uri: pending.redirectUri, code_verifier: pending.verifier })
  let username = ''
  try {
    const response = await fetch(`${API}/users/me`, { headers: { authorization: `Bearer ${tokens.accessToken}` }, signal: AbortSignal.timeout(9_000) })
    username = (await response.json())?.data?.username ?? ''
  } catch { /* The name is only shown on the page. */ }
  await writeSocialSetting('x', { ...tokens, username })
}

async function accessToken() {
  if (!xConfigured()) throw new SocialError('x_not_set', { status: 503 })
  const connection = await readSocialSetting('x')
  if (!connection) throw new SocialError('x_not_connected', { status: 409 })
  if (connection.expiresAt > Date.now() + 60_000) return connection.accessToken
  try {
    // X replaces the refresh token on every use, so the new one is saved before it is needed.
    const tokens = await requestToken({ grant_type: 'refresh_token', refresh_token: connection.refreshToken })
    await writeSocialSetting('x', { ...connection, ...tokens })
    return tokens.accessToken
  } catch (error) {
    if (error.code === 'x_not_connected') await deleteSocialSetting('x')
    throw error
  }
}

/** `unsure` is set when X may have accepted the request even though no clear answer came back. */
async function callX(path, init) {
  const token = await accessToken()
  let response
  try {
    response = await fetch(`${API}${path}`, { ...init, headers: { ...init.headers, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) })
  } catch { throw Object.assign(new SocialError('x_failed'), { unsure: true }) }
  const body = await response.json().catch(() => ({}))
  if (response.ok && body?.data?.id) return body.data
  const detail = String(body?.detail ?? body?.errors?.[0]?.message ?? body?.title ?? '').slice(0, 300)
  if (response.ok || response.status >= 500) throw Object.assign(new SocialError('x_failed', { detail }), { unsure: true })
  if (response.status === 401) throw new SocialError('x_not_connected', { status: 409, detail })
  throw new SocialError(response.status === 402 ? 'x_credits' : response.status === 429 ? 'x_limit' : 'x_rejected', { detail })
}

export async function uploadXImage(blob) {
  if (blob.size > MAX_IMAGE_BYTES) throw new SocialError('image_large')
  const form = new FormData()
  form.append('media_category', 'tweet_image')
  form.append('media', blob, 'photo')
  return (await callX('/media/upload', { method: 'POST', body: form })).id
}

export async function createXPost({ text, mediaIds, replyTo }) {
  const body = { ...(text ? { text } : {}), ...(mediaIds.length ? { media: { media_ids: mediaIds } } : {}), ...(replyTo ? { reply: { in_reply_to_tweet_id: replyTo } } : {}) }
  return (await callX('/tweets', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).id
}
