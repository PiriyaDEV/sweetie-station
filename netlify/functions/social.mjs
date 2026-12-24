import { deleteSocialSetting, listXThreads, writeSocialSetting } from '../lib/database.mjs'
import { downloadInstagramImage, findInstagramPost, instagramConfigured, listInstagramPosts } from '../lib/instagram.mjs'
import { createSessionToken, getSessionSecret, hasValidSession, jsonResponse, sameOriginRequest, sessionCookie } from '../lib/session.mjs'
import { SocialError } from '../lib/social-error.mjs'
import { BUILT_IN_IMAGES, forgetThread, readTemplate, removeSavedPost, startThread, stepThread, threadView } from '../lib/x-thread.mjs'
import { startXConnection, xAccount, xConfigured } from '../lib/x.mjs'

const instagramId = (value) => {
  if (typeof value !== 'string' || !/^\d{1,30}$/.test(value)) throw new SocialError('ig_not_found', { status: 400 })
  return value
}

async function withThreads(posts) {
  const threads = new Map((await listXThreads(posts.map((post) => post.id))).map((thread) => [thread.instagramId, threadView(thread)]))
  return posts.map((post) => ({ ...post, thread: threads.get(post.id) ?? null }))
}

function validTemplate(value) {
  const { hashtagSets, closingText, closingImages } = value ?? {}
  if (!Array.isArray(hashtagSets) || hashtagSets.length > 20) return null
  if (hashtagSets.some((set) => typeof set?.name !== 'string' || !set.name.trim() || set.name.length > 40 || !Array.isArray(set.tags) || set.tags.length > 30 || set.tags.some((tag) => typeof tag !== 'string' || !/^#[^\s#]{1,80}$/u.test(tag)))) return null
  if (typeof closingText !== 'string' || closingText.length > 4000) return null
  if (!Array.isArray(closingImages) || closingImages.length > 4 || closingImages.some((image) => typeof image !== 'string' || image.length > 1_300_000 || (!BUILT_IN_IMAGES.includes(image) && !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)))) return null
  return { hashtagSets: hashtagSets.map((set) => ({ name: set.name.trim(), tags: [...new Set(set.tags)] })), closingText: closingText.trim(), closingImages }
}

// Admin-only: copy the shop's Instagram posts to X as a thread.
export default async function handler(request) {
  const secret = getSessionSecret()
  const adminUsername = process.env.SWEETIE_ADMIN_USERNAME || 'admin'
  if (!secret) return jsonResponse(503, { error: 'The server is not set up yet.' })
  const session = hasValidSession(request)
  if (!session || session.username !== adminUsername) return jsonResponse(401, { error: 'Your session has expired. Please sign in again.' })
  const headers = { 'set-cookie': sessionCookie(request, createSessionToken(session.username, secret)) }

  try {
    if (request.method === 'GET') {
      const params = new URL(request.url).searchParams
      if (params.get('view') === 'posts') {
        const page = await listInstagramPosts(params.get('after') ?? '')
        return jsonResponse(200, { ...page, posts: await withThreads(page.posts) }, headers)
      }
      if (params.get('view') === 'photo') {
        const id = params.get('id') ?? ''
        instagramId(id.replace(/-cover$/, ''))
        const photo = await downloadInstagramImage(id)
        const photoHeaders = { 'content-type': photo.type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes' }
        // Safari plays a video only when it can ask for it in parts.
        const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range') ?? '')
        const first = Number(range?.[1])
        const last = Math.min(range?.[2] ? Number(range[2]) : Infinity, photo.size - 1)
        if (!range || first > last) return new Response(photo, { headers: photoHeaders })
        return new Response(photo.slice(first, last + 1, photo.type), { status: 206, headers: { ...photoHeaders, 'content-range': `bytes ${first}-${last}/${photo.size}` } })
      }
      if (params.get('view') === 'link') {
        const [post] = await withThreads([await findInstagramPost(params.get('url') ?? '')])
        return jsonResponse(200, { post }, headers)
      }
      const [account, template] = await Promise.all([xAccount(), readTemplate()])
      return jsonResponse(200, { instagram: { configured: instagramConfigured() }, x: { configured: xConfigured(), connected: Boolean(account), username: account?.username ?? '' }, template }, headers)
    }

    if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'GET, POST' })
    if (!sameOriginRequest(request)) return jsonResponse(403, { error: 'Requests must come from this site.' }, headers)
    let body
    try { body = await request.json() } catch { return jsonResponse(400, { error: 'Invalid request.' }, headers) }

    switch (body?.action) {
      case 'connect': {
        const { url, state } = await startXConnection(`${new URL(request.url).origin}/api/x-auth`)
        const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
        // Lax, because X sends the browser back from another site and the session cookie is not included then.
        return jsonResponse(200, { url }, { 'set-cookie': `sweetie_x_state=${state}; HttpOnly; SameSite=Lax; Path=/api/x-auth; Max-Age=600${secure}` })
      }
      case 'disconnect':
        await deleteSocialSetting('x')
        return jsonResponse(200, { ok: true }, headers)
      case 'template': {
        const template = validTemplate(body.template)
        if (!template) return jsonResponse(400, { error: 'Invalid template.', code: 'bad_template' }, headers)
        await writeSocialSetting('template', template)
        return jsonResponse(200, { template }, headers)
      }
      case 'start': {
        const text = typeof body.text === 'string' ? body.text.trim() : ''
        const imageIds = Array.isArray(body.imageIds) ? [...new Set(body.imageIds)] : []
        if (text.length > 25_000 || imageIds.length > 20) return jsonResponse(400, { error: 'Invalid thread.', code: 'empty' }, headers)
        if (xConfigured() && !await xAccount()) throw new SocialError('x_not_connected', { status: 409 })
        return jsonResponse(201, { thread: await startThread({ instagramId: instagramId(body.instagramId), text, imageIds, withClosing: body.withClosing === true, again: body.again === true }) }, headers)
      }
      case 'step':
        return jsonResponse(200, { thread: await stepThread(instagramId(body.instagramId), { origin: new URL(request.url).origin, retryUnsure: body.retryUnsure === true }) }, headers)
      case 'remove':
        await removeSavedPost(instagramId(body.instagramId))
        return jsonResponse(200, { ok: true }, headers)
      case 'forget':
        await forgetThread(instagramId(body.instagramId))
        return jsonResponse(200, { ok: true }, headers)
      default:
        return jsonResponse(400, { error: 'Unknown action.' }, headers)
    }
  } catch (error) {
    if (error instanceof SocialError) return jsonResponse(error.status, { error: error.message, code: error.code, detail: error.detail }, headers)
    console.error('Post to X request failed.', error instanceof Error ? error.message : error)
    return jsonResponse(500, { error: 'Something went wrong.', code: 'server' }, headers)
  }
}
