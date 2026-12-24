import { createXThread, deleteInstagramPost, deleteXThread, listXThreads, lockXThread, readSocialSetting, saveXThread, unlockXThread } from './database.mjs'
import { downloadInstagramImage, getInstagramPost } from './instagram.mjs'
import { SocialError } from './social-error.mjs'
import { createXPost, uploadXImage } from './x.mjs'

export const IMAGES_PER_POST = 4
// Uploaded images can be attached for about a day; upload again well before that.
const MEDIA_LIFETIME = 12 * 60 * 60_000

/** Closing photos that ship with the app; other closing photos are stored as data URLs. */
export const BUILT_IN_IMAGES = ['/post-x/line-group.jpg', '/post-x/all-products.jpg']

export const DEFAULT_TEMPLATE = {
  hashtagSets: [
    { name: 'DEFAULT', tags: ['#รับพรีsweetiestation', '#พรีออเดอร์จีน', '#รับหิ้วจีน', '#หิ้วจีน'] },
    { name: 'CHIIKAWA', tags: ['#รับพรีsweetiestation', '#ตลาดนัดchiikawa', '#ตลาดนัดชิคาวะ', '#chiikawa'] },
    { name: 'SANRIO', tags: ['#รับพรีsweetiestation', '#ตลาดนัดsanrio', '#sanrio', '#คิตตี้', '#พรีออเดอร์จีน'] },
    { name: 'POP MART', tags: ['#รับพรีsweetiestation', '#ตลาดนัดpopmart', '#popmart', '#ป๊อปมาร์ท', '#พรีออเดอร์จีน'] },
    { name: 'POKEMON', tags: ['#รับพรีsweetiestation', '#ตลาดนัดโปเกม่อน', '#pokemon', '#โปเกม่อน', '#พรีออเดอร์จีน'] },
  ],
  closingText: [
    'สนใจสั่งซื้อ / พรีสินค้าทัก LINE OA 👩🏻‍💻✨\nLINE: @sweetie.station', 'https://lin.ee/P6M3sj7?utm_medium=social&utm_source=heylink.me',
    'เข้ากลุ่มพรีออเดอร์เพื่อดูสินค้าใหม่ๆ ✈️🌻', 'https://line.me/ti/g2/nW7d7KE8x7Om6LrUpcArkTi-oJ5zw_hOxxrBeA?utm_source=invitation&utm_medium=QR_code&utm_campaign=default',
    'ดูรายการสิ้นค้าทั้งหมดผ่านไดฟ์ (แยกหมวดหมู่ให้แล้วค่ะ) 📁', 'https://drive.google.com/drive/mobile/folders/1hGnPMDP2G8Z3NF9_Il1C5yVf7kfBjmxz?usp=sharing',
  ].join('\n\n'),
  closingImages: BUILT_IN_IMAGES,
}

export async function readTemplate() {
  return { ...DEFAULT_TEMPLATE, ...await readSocialSetting('template') }
}

export function threadView(thread) {
  return {
    done: thread.done,
    url: thread.parts[0]?.postId ? `https://x.com/i/status/${thread.parts[0].postId}` : '',
    parts: thread.parts.map((part) => ({ images: part.images.length, uploaded: part.postId ? part.images.length : part.mediaIds.length, posted: Boolean(part.postId), unsure: Boolean(part.sending) })),
  }
}

/** X names have no dots, so "@sweetie.station" would link to and notify somebody else's @sweetie; any LINE ID ("LINE OA: @shop") has the same problem. A space keeps it plain text. Same rule as in src/postToX.ts. */
export const withoutWrongMentions = (text) => text.replace(/(?<![\w@/.])@(?=\w+\.\w)|(?<=(?<!\w)line(?:[ \t]*(?:oa|id|official|account))*[ \t]*[:：]?[ \t]*)@(?=\w)/gi, '@ ')

/** First post: the caption with four photos. More photos follow as replies, then the closing post with the shop's links and QR codes. */
export function planThread({ text, images, closing }) {
  const part = (partText, partImages) => ({ text: withoutWrongMentions(partText), images: partImages, mediaIds: [], uploadedAt: 0, sending: false, postId: '' })
  const parts = []
  for (let index = 0; index < Math.max(images.length, 1); index += IMAGES_PER_POST) parts.push(part(index === 0 ? text : '', images.slice(index, index + IMAGES_PER_POST)))
  if (closing) parts.push(part(closing.text, closing.images))
  return parts
}

export async function startThread({ instagramId, text, imageIds, withClosing, again }) {
  const post = await getInstagramPost(instagramId)
  const known = new Set(post.images.map((image) => image.id))
  if (imageIds.some((id) => !known.has(id))) throw new SocialError('image_failed', { status: 400 })
  if (!text && !imageIds.length) throw new SocialError('empty', { status: 400 })
  const template = withClosing ? await readTemplate() : null
  const closing = template && (template.closingText || template.closingImages.length)
    ? { text: template.closingText, images: template.closingImages.map((_, index) => ({ closing: index })) }
    : null
  const [existing] = await listXThreads([instagramId])
  if (existing) {
    const started = existing.parts.some((part) => part.postId || part.sending)
    if (started && !(existing.done && again)) throw new SocialError('exists', { status: 409 })
    if (!await deleteXThread(instagramId)) throw new SocialError('busy', { status: 409 })
  }
  const parts = planThread({ text, images: imageIds.map((id) => ({ instagram: id })), closing })
  if (!await createXThread(instagramId, parts)) throw new SocialError('busy', { status: 409 })
  return threadView({ parts, done: false })
}

/** `readBuiltIn` returns the bytes of a closing photo that ships with the app. */
export async function loadImage(image, readBuiltIn) {
  if (image.instagram) return downloadInstagramImage(image.instagram)
  const source = (await readTemplate()).closingImages[image.closing]
  if (BUILT_IN_IMAGES.includes(source)) {
    return new Blob([await readBuiltIn(source)], { type: 'image/jpeg' })
  }
  const match = /^data:(image\/[a-z]+);base64,(.+)$/.exec(source ?? '')
  if (!match) throw new SocialError('image_failed')
  return new Blob([Buffer.from(match[2], 'base64')], { type: match[1] })
}

const fetchBuiltIn = (origin) => async (path) => {
  const response = await fetch(`${origin}${path}`, { signal: AbortSignal.timeout(9_000) }).catch(() => null)
  if (!response?.ok || !response.headers.get('content-type')?.startsWith('image/')) throw new SocialError('image_failed')
  return response.arrayBuffer()
}

/** Does the next small piece of work: upload one image or publish one post. Each call stays well inside the function time limit. */
export async function stepThread(instagramId, { origin, retryUnsure = false }) {
  if (!await lockXThread(instagramId, 90_000)) throw new SocialError('busy', { status: 409 })
  try {
    const [{ parts, done }] = await listXThreads([instagramId])
    const save = () => saveXThread(instagramId, parts, parts.every((part) => part.postId))
    const index = parts.findIndex((part) => !part.postId)
    if (index < 0) return threadView({ parts, done })
    const part = parts[index]
    if (part.sending) {
      // The last try got no clear answer, so the post may be live. Only the admin can tell.
      if (!retryUnsure) return threadView({ parts, done })
      part.sending = false
    }
    if (part.mediaIds.length && Date.now() - part.uploadedAt > MEDIA_LIFETIME) part.mediaIds = []
    if (part.mediaIds.length < part.images.length) {
      const image = await loadImage(part.images[part.mediaIds.length], fetchBuiltIn(origin))
      if (image.type.startsWith('video/')) throw new SocialError('video_api', { status: 400 }) // only the browser way can post videos
      const mediaId = await uploadXImage(image)
      if (!part.mediaIds.length) part.uploadedAt = Date.now()
      part.mediaIds.push(mediaId)
      await save()
    } else {
      part.sending = true
      await save()
      try {
        part.postId = await createXPost({ text: part.text, mediaIds: part.mediaIds, replyTo: parts[index - 1]?.postId })
      } catch (error) {
        if (!error.unsure) { part.sending = false; await save() }
        throw error
      }
      part.sending = false
      await save()
    }
    return threadView({ parts, done: parts.every((item) => item.postId) })
  } finally {
    await unlockXThread(instagramId)
  }
}

/** Removes a saved Instagram post and its waiting thread. The record of a finished thread stays, so the post is still known as posted if it is fetched again. */
export async function removeSavedPost(instagramId) {
  const [thread] = await listXThreads([instagramId])
  if (thread && !thread.done) {
    if (thread.parts.some((part) => part.sending || part.postId)) throw new SocialError('posting', { status: 409 })
    await forgetThread(instagramId)
  }
  await deleteInstagramPost(instagramId)
}

export async function forgetThread(instagramId) {
  if (!await deleteXThread(instagramId)) throw new SocialError('busy', { status: 409 })
}

// The free way: the post-to-x skill publishes waiting threads in the browser and reports back here.

/** The last check before X: puts right any LINE ID that would become a mention, and keeps the stored thread the same. */
export async function checkLineIds(instagramId, parts) {
  const fixed = parts.map((part) => ({ ...part, text: withoutWrongMentions(part.text) }))
  const count = fixed.filter((part, index) => part.text !== parts[index].text).length
  if (count) await saveXThread(instagramId, fixed, false)
  return { parts: fixed, count }
}

async function waitingThread(instagramId) {
  const [thread] = await listXThreads([instagramId])
  if (!thread || thread.done) throw new SocialError('not_waiting', { status: 404 })
  return thread
}

/** Marks a thread right before (true) it goes live, or as certainly not live (false), so a broken run is checked instead of repeated. */
export async function markPosting(instagramId, posting) {
  const { parts } = await waitingThread(instagramId)
  if (posting && parts.some((part) => withoutWrongMentions(part.text) !== part.text)) throw new Error('A LINE ID in this thread would link to another X account. Run "next" again and fill in the corrected text.')
  parts[0].sending = posting
  await saveXThread(instagramId, parts, false)
}

export async function markPosted(instagramId, link) {
  const postId = /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/\w+\/status\/(\d+)/.exec(link)?.[1]
  if (!postId) throw new SocialError('bad_x_link', { status: 400 })
  const { parts } = await waitingThread(instagramId)
  await saveXThread(instagramId, parts.map((part, index) => ({ ...part, sending: false, postId: index === 0 ? postId : 'browser' })), true)
}
