/** Client for /api/social: the shop's Instagram posts and their X threads. */

export type XThread = { done: boolean; url: string; parts: { images: number; uploaded: number; posted: boolean; unsure: boolean }[] }
/** `cover` is the still picture of a video; photos have none. */
export type InstagramMedia = { id: string; url: string; cover?: string }
export type InstagramPost = { id: string; caption: string; permalink: string; timestamp: string; thumbnail: string; images: InstagramMedia[]; skipped: number; thread: XThread | null }
export type HashtagSet = { name: string; tags: string[] }
export type PostTemplate = { hashtagSets: HashtagSet[]; closingText: string; closingImages: string[] }
export type SocialStatus = { instagram: { configured: boolean }; x: { configured: boolean; connected: boolean; username: string }; template: PostTemplate }

export const IMAGES_PER_POST = 4

export class PostToXError extends Error {
  code: string
  detail: string
  constructor(code: string, detail = '') {
    super(code)
    this.code = code
    this.detail = detail
  }
}

async function request<T>(query: string, body?: Record<string, unknown>): Promise<T> {
  let response: Response
  try {
    response = await fetch(`/api/social${query}`, body
      ? { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }
      : { credentials: 'include', cache: 'no-store' })
  } catch { throw new PostToXError('server') }
  const result = await response.json().catch(() => ({})) as T & { code?: string; detail?: string }
  if (!response.ok) throw new PostToXError(result.code ?? 'server', result.detail)
  return result
}

export const getSocialStatus = () => request<SocialStatus>('')
export const getInstagramPosts = (after = '') => request<{ posts: InstagramPost[]; next: string }>(`?view=posts&after=${encodeURIComponent(after)}`)
export const findPostByLink = async (link: string) => (await request<{ post: InstagramPost }>(`?view=link&url=${encodeURIComponent(link)}`)).post
export const connectX = async () => (await request<{ url: string }>('', { action: 'connect' })).url
export const disconnectX = () => request('', { action: 'disconnect' })
export const saveTemplate = async (template: PostTemplate) => (await request<{ template: PostTemplate }>('', { action: 'template', template })).template
export const startThread = async (plan: { instagramId: string; text: string; imageIds: string[]; withClosing: boolean; again: boolean }) => (await request<{ thread: XThread }>('', { action: 'start', ...plan })).thread
export const stepThread = async (instagramId: string, retryUnsure = false) => (await request<{ thread: XThread }>('', { action: 'step', instagramId, retryUnsure })).thread
export const removePost = (instagramId: string) => request('', { action: 'remove', instagramId })
export const forgetThread = (instagramId: string) => request('', { action: 'forget', instagramId })

/** What the thread will say on X, where "@sweetie.station" would link to somebody else's @sweetie, like any LINE ID. Same rule as in netlify/lib/x-thread.mjs. */
export const withoutWrongMentions = (text: string) => text.replace(/(?<![\w@/.])@(?=\w+\.\w)|(?<=(?<!\w)line(?:[ \t]*(?:oa|id|official|account))*[ \t]*[:：]?[ \t]*)@(?=\w)/gi, '@ ')

/** Splits typed text into "#tag" values; the # is optional. */
export function parseHashtags(text: string) {
  return [...new Set(text.split(/[\s,#]+/).filter(Boolean).map((tag) => `#${tag}`))]
}

/** The set whose name or own hashtags appear in the caption, else the first one. */
export function suggestHashtagSet(caption: string, sets: HashtagSet[]) {
  const text = caption.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase() // so "Pokémon" matches "pokemon"
  const score = (set: HashtagSet) => [set.name, ...set.tags.filter((tag) => sets.filter((other) => other.tags.includes(tag)).length === 1).map((tag) => tag.slice(1))].filter((word) => text.includes(word.toLowerCase())).length
  return sets.reduce((best, set, index) => score(set) > score(sets[best]) ? index : best, 0)
}
