import { createHash } from 'node:crypto'
import { listSavedInstagramPosts, readInstagramPhoto, readSocialSetting, saveInstagramPost, writeSocialSetting } from './database.mjs'
import { SocialError } from './social-error.mjs'

// Two sources for the shop's posts. Without a token: posts the post-to-x skill saved from the browser.
// With INSTAGRAM_ACCESS_TOKEN: Instagram API with Instagram Login; the first token comes from the Meta app dashboard.
const API = 'https://graph.instagram.com'
const VERSION = 'v27.0'
const MEDIA_FIELDS = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,children{id,media_type,media_url}'

export function instagramConfigured() {
  return Boolean(process.env.INSTAGRAM_ACCESS_TOKEN)
}

const fingerprint = (token) => createHash('sha256').update(token).digest('hex')

async function currentToken() {
  const original = process.env.INSTAGRAM_ACCESS_TOKEN
  if (!original) throw new SocialError('ig_not_set', { status: 503 })
  // A refreshed copy is used only while it belongs to the token in the environment, so replacing that token takes effect at once.
  const stored = await readSocialSetting('instagram')
  return stored?.source === fingerprint(original) && stored.expiresAt > Date.now() ? stored.token : original
}

async function graph(path, params = {}) {
  const url = new URL(`${API}/${path}`)
  for (const [key, value] of Object.entries({ ...params, access_token: await currentToken() })) url.searchParams.set(key, String(value))
  let response
  try { response = await fetch(url, { signal: AbortSignal.timeout(9_000) }) } catch { throw new SocialError('ig_failed') }
  const body = await response.json().catch(() => ({}))
  if (response.ok) return body
  if (body?.error?.code === 190) throw new SocialError('ig_token')
  throw new SocialError('ig_failed', { detail: String(body?.error?.message ?? '').slice(0, 300) })
}

/** Instagram drops the "@" from captions; put it back in front of the shop's own name. */
export function restoreHandle(caption, username) {
  if (!username) return caption
  const name = username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return caption.replace(new RegExp(`(?<![@\\w./#])${name}(?![\\w])`, 'g'), `@${username}`)
}

function asPost(media, username) {
  const items = media.media_type === 'CAROUSEL_ALBUM' ? media.children?.data ?? [] : [media]
  const images = items.filter((item) => item.media_type === 'IMAGE' && item.media_url).map((item) => ({ id: item.id, url: item.media_url }))
  return {
    id: media.id,
    caption: restoreHandle(media.caption ?? '', username),
    permalink: media.permalink ?? '',
    timestamp: media.timestamp ?? '',
    thumbnail: images[0]?.url ?? media.thumbnail_url ?? '',
    images,
    skipped: items.length - images.length,
  }
}

const savedAsPost = ({ id, code, caption, takenAt, skipped, imageIds }) => {
  const url = (image) => `/api/social?view=photo&id=${image}`
  // A video is stored with a still picture of it, named `<id>-cover`.
  const images = imageIds.filter((image) => !image.endsWith('-cover')).map((image) => ({ id: image, url: url(image), ...(imageIds.includes(`${image}-cover`) ? { cover: url(`${image}-cover`) } : {}) }))
  return { id, caption, permalink: `https://www.instagram.com/p/${code}/`, timestamp: new Date(takenAt * 1000).toISOString(), thumbnail: images[0]?.cover ?? images[0]?.url ?? '', images, skipped }
}

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']
/** Checks and stores a file made by the skill's save-instagram-post.js. */
export async function importInstagramPost(file, owner = 'sweetie.station') {
  const { id, code, caption, takenAt, skipped, images } = file ?? {}
  const digits = (value) => typeof value === 'string' && /^\d{1,30}$/.test(value)
  if (file?.owner !== owner) throw new Error(`This post belongs to ${file?.owner ?? 'an unknown account'}, not ${owner}.`)
  if (!digits(id) || !/^[\w-]{1,40}$/.test(code) || typeof caption !== 'string' || !Number.isFinite(takenAt) || !Number.isInteger(skipped) || !Array.isArray(images) || images.length > 20) throw new Error('This is not a saved Instagram post.')
  const filled = (value) => typeof value === 'string' && value !== ''
  if (images.some((image) => !digits(image?.id) || !filled(image.data) || !(PHOTO_TYPES.includes(image.type) || (image.type === 'video/mp4' && filled(image.cover))))) throw new Error('A photo or video in this file is damaged.')
  const videos = images.filter((image) => image.type === 'video/mp4')
  const stored = [...images, ...videos.map((video) => ({ id: `${video.id}-cover`, type: 'image/jpeg', data: video.cover }))]
  await saveInstagramPost({ id, code, caption, takenAt, skipped, images: stored.map((image) => ({ id: image.id, type: image.type, data: Buffer.from(image.data, 'base64') })) })
  return { id, code, photos: images.length - videos.length, videos: videos.length, skippedVideos: skipped }
}

async function shopUsername() {
  return (await graph(`${VERSION}/me`, { fields: 'user_id,username' })).username ?? ''
}

export async function listInstagramPosts(after = '') {
  if (!instagramConfigured()) return { username: '', posts: (await listSavedInstagramPosts()).map(savedAsPost), next: '' }
  const [username, page] = await Promise.all([shopUsername(), graph(`${VERSION}/me/media`, { fields: MEDIA_FIELDS, limit: 18, ...(after ? { after } : {}) })])
  return { username, posts: (page.data ?? []).map((media) => asPost(media, username)), next: page.paging?.next ? page.paging.cursors?.after ?? '' : '' }
}

export async function getInstagramPost(id) {
  if (!/^\d{1,30}$/.test(id)) throw new SocialError('ig_not_found', { status: 404 })
  if (!instagramConfigured()) {
    const saved = (await listSavedInstagramPosts()).find((post) => post.id === id)
    if (!saved) throw new SocialError('ig_not_saved', { status: 404 })
    return savedAsPost(saved)
  }
  const [username, media] = await Promise.all([shopUsername(), graph(`${VERSION}/${id}`, { fields: MEDIA_FIELDS })])
  return asPost(media, username)
}

export function instagramShortcode(link) {
  return /instagram\.com\/(?:[\w.]+\/)?(?:p|reels?|tv)\/([\w-]+)/i.exec(String(link))?.[1] ?? ''
}

/** Finds one of the shop's own posts from its link. The API has no lookup by link, so this walks back through recent posts. */
export async function findInstagramPost(link) {
  const shortcode = instagramShortcode(link)
  if (!shortcode) throw new SocialError('ig_bad_link', { status: 400 })
  if (!instagramConfigured()) {
    const saved = (await listSavedInstagramPosts()).find((post) => post.code === shortcode)
    if (!saved) throw new SocialError('ig_not_saved', { status: 404 })
    return savedAsPost(saved)
  }
  let after = ''
  for (let page = 0; page < 6; page += 1) {
    const result = await graph(`${VERSION}/me/media`, { fields: 'id,permalink', limit: 100, ...(after ? { after } : {}) })
    const match = (result.data ?? []).find((media) => instagramShortcode(media.permalink) === shortcode)
    if (match) return getInstagramPost(match.id)
    after = result.paging?.next ? result.paging.cursors?.after ?? '' : ''
    if (!after) break
  }
  throw new SocialError('ig_not_found', { status: 404 })
}

/** Image links expire, so ask for a fresh one right before downloading. */
export async function downloadInstagramImage(id) {
  const saved = await readInstagramPhoto(id)
  if (saved) return new Blob([saved.data], { type: saved.type })
  if (!instagramConfigured()) throw new SocialError('image_failed')
  const media = await graph(`${VERSION}/${id}`, { fields: 'id,media_type,media_url' })
  if (!media.media_url) throw new SocialError('image_failed')
  let response
  try { response = await fetch(media.media_url, { signal: AbortSignal.timeout(9_000) }) } catch { throw new SocialError('image_failed') }
  const type = (response.headers.get('content-type') ?? '').split(';')[0]
  if (!response.ok || !type.startsWith('image/')) throw new SocialError('image_failed')
  return new Blob([await response.arrayBuffer()], { type })
}

/** Long-lived tokens last 60 days and can be renewed once they are a day old. */
export async function refreshInstagramToken() {
  if (!instagramConfigured()) return false
  const result = await graph('refresh_access_token', { grant_type: 'ig_refresh_token' })
  if (!result.access_token) throw new SocialError('ig_token')
  await writeSocialSetting('instagram', { source: fingerprint(process.env.INSTAGRAM_ACCESS_TOKEN), token: result.access_token, expiresAt: Date.now() + Number(result.expires_in || 0) * 1000 })
  return true
}
