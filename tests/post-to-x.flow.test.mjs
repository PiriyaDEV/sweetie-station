import assert from 'node:assert/strict'
import test from 'node:test'
import { createMemoryDatabaseAdapter } from './helpers/memory-database.mjs'

Object.assign(process.env, { SWEETIE_ADMIN_USERNAME: 'qa-admin', SWEETIE_SESSION_SECRET: 'synthetic-session-secret', INSTAGRAM_ACCESS_TOKEN: 'ig-token', X_API_POSTING: '1', X_CLIENT_ID: 'client', X_CLIENT_SECRET: 'client-secret' })
const database = createMemoryDatabaseAdapter()
const [{ default: social }, { default: xAuth }, { createSessionToken }, { setDatabaseAdapterForTests }, { restoreHandle, refreshInstagramToken }] = await Promise.all([
  import('../netlify/functions/social.mjs'), import('../netlify/functions/x-auth.mjs'), import('../netlify/lib/session.mjs'), import('../netlify/lib/database.mjs'), import('../netlify/lib/instagram.mjs'),
])
setDatabaseAdapterForTests(database)
const origin = 'https://synthetic.local'
const cookie = `sweetie_session=${createSessionToken('qa-admin', process.env.SWEETIE_SESSION_SECRET)}`
const get = (query = '') => social(new Request(`${origin}/api/social${query}`, { headers: { cookie } }))
const post = (payload, headers = { cookie, origin }) => social(new Request(`${origin}/api/social`, { method: 'POST', headers, body: JSON.stringify(payload) }))
const json = async (response) => ({ status: response.status, ...await (await response).json() })

const album = {
  id: '100', caption: 'SALE\nline : sweetie.station', media_type: 'CAROUSEL_ALBUM', permalink: 'https://www.instagram.com/p/DhQTsWCGNN-/', timestamp: '2026-12-23T00:00:00+0000',
  children: { data: [...[1, 2, 3, 4, 5, 6].map((id) => ({ id: String(id), media_type: 'IMAGE', media_url: `https://cdn.test/${id}.jpg` })), { id: '7', media_type: 'VIDEO', media_url: 'https://cdn.test/7.mp4' }] },
}
let tweets, tokenCalls, tweetReply
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input))
  if (url.hostname === 'cdn.test' || url.pathname.startsWith('/post-x/')) return new Response('jpeg', { headers: { 'content-type': 'image/jpeg' } })
  if (url.hostname === 'graph.instagram.com') {
    if (url.pathname === '/refresh_access_token') return Response.json({ access_token: 'ig-renewed', expires_in: 5_000_000 })
    if (url.pathname.endsWith('/me')) return Response.json({ username: 'sweetie.station' })
    if (url.pathname.endsWith('/me/media')) return Response.json({ data: [album] })
    const id = url.pathname.split('/').pop()
    return Response.json(id === '100' ? album : album.children.data.find((child) => child.id === id))
  }
  if (url.pathname === '/2/oauth2/token') { tokenCalls.push(Object.fromEntries(new URLSearchParams(init.body))); return Response.json({ access_token: `at-${tokenCalls.length}`, refresh_token: `rt-${tokenCalls.length}`, expires_in: 7200 }) }
  if (url.pathname === '/2/users/me') return Response.json({ data: { id: '9', username: 'sweetie_station' } })
  if (url.pathname === '/2/media/upload') { assert.equal(init.body.get('media_category'), 'tweet_image'); return Response.json({ data: { id: `m${Math.random()}` } }) }
  if (url.pathname === '/2/tweets') {
    const failure = tweetReply?.()
    if (failure) return failure
    tweets.push(JSON.parse(init.body))
    return Response.json({ data: { id: `${tweets.length}000` } }, { status: 201 })
  }
  throw new Error(`Unexpected request ${url}`)
}
test.beforeEach(async () => {
  tweets = []; tokenCalls = []; tweetReply = null
  database.state.xThreads.clear(); database.state.socialSettings.clear()
  await database.writeSocialSetting('x', { accessToken: 'at', refreshToken: 'rt', expiresAt: Date.now() + 3_600_000, username: 'sweetie_station' })
})
const start = (extra = {}) => post({ action: 'start', instagramId: '100', text: 'SALE\n\n#sanrio', imageIds: ['1', '2', '3', '4', '5', '6'], withClosing: true, ...extra })
async function finish() {
  for (let index = 0; index < 30; index += 1) {
    const result = await json(await post({ action: 'step', instagramId: '100' }))
    if (result.status !== 200 || result.thread.done) return result
  }
  throw new Error('Thread never finished')
}

test('only the signed-in admin on this site can post', async () => {
  assert.equal((await social(new Request(`${origin}/api/social`))).status, 401)
  assert.equal((await post({ action: 'start' }, { cookie, origin: 'https://evil.test' })).status, 403)
})

test('an Instagram post is found by its link, with its photos and the shop handle restored', async () => {
  const { post: found } = await json(await get(`?view=link&url=${encodeURIComponent('https://www.instagram.com/p/DhQTsWCGNN-/?utm_source=ig_web_copy_link')}`))
  assert.equal(found.caption, 'SALE\nline : @sweetie.station')
  assert.equal(found.images.length, 6)
  assert.equal(found.skipped, 1)
  assert.equal((await json(await get('?view=link&url=https://www.instagram.com/p/missing/'))).code, 'ig_not_found')
  assert.equal(restoreHandle('@sweetie.station instagram.com/sweetie.station', 'sweetie.station'), '@sweetie.station instagram.com/sweetie.station')
})

test('photos become a reply chain of four per post and the closing post comes last', async () => {
  await post({ action: 'template', template: { hashtagSets: [{ name: 'SANRIO', tags: ['#sanrio'] }], closingText: 'LINE', closingImages: ['/post-x/line-group.jpg', 'data:image/jpeg;base64,BBBB'] } })
  assert.equal((await start()).status, 201)
  const { thread } = await finish()
  assert.equal(thread.url, 'https://x.com/i/status/1000')
  assert.deepEqual(tweets.map((tweet) => [tweet.text, tweet.media.media_ids.length, tweet.reply?.in_reply_to_tweet_id]), [['SALE\n\n#sanrio', 4, undefined], [undefined, 2, '1000'], ['LINE', 2, '2000']])
  assert.equal((await json(await start())).code, 'exists')
  await post({ action: 'step', instagramId: '100' })
  assert.equal(tweets.length, 3)
  assert.equal((await start({ again: true })).status, 201)
})

test('a rejected post can be retried from where it stopped', async () => {
  await start({ withClosing: false })
  tweetReply = () => tweets.length === 1 ? Response.json({ detail: 'No credits' }, { status: 402 }) : null
  const failed = await finish()
  assert.equal(failed.code, 'x_credits')
  tweetReply = null
  await finish()
  assert.equal(tweets.length, 2)
  assert.equal(tweets[1].reply.in_reply_to_tweet_id, '1000')
})

test('a post with no clear answer is never sent again without the admin saying so', async () => {
  await start({ imageIds: ['1'], withClosing: false })
  tweetReply = () => new Response('', { status: 503 })
  assert.equal((await finish()).code, 'x_failed')
  tweetReply = null
  const waiting = await json(await post({ action: 'step', instagramId: '100' }))
  assert.equal(waiting.thread.parts[0].unsure, true)
  assert.equal(tweets.length, 0)
  const retried = await json(await post({ action: 'step', instagramId: '100', retryUnsure: true }))
  assert.equal(retried.thread.done, true)
  assert.equal(tweets.length, 1)
})

test('two tabs cannot run the same thread at once', async () => {
  await start()
  await database.lockXThread('100', 10_000)
  assert.equal((await json(await post({ action: 'step', instagramId: '100' }))).code, 'busy')
  assert.equal((await json(await post({ action: 'forget', instagramId: '100' }))).code, 'busy')
})

test('connecting X needs the browser that started it, and expired access is renewed', async () => {
  await database.deleteSocialSetting('x')
  assert.equal((await json(await start())).code, 'x_not_connected')
  const response = await post({ action: 'connect' })
  const stateCookie = response.headers.get('set-cookie').split(';')[0]
  const url = new URL((await response.json()).url)
  assert.equal(url.searchParams.get('redirect_uri'), `${origin}/api/x-auth`)
  const callback = `${origin}/api/x-auth?code=abc&state=${url.searchParams.get('state')}`
  assert.match((await xAuth(new Request(callback))).headers.get('location'), /failed/)
  assert.match((await xAuth(new Request(callback, { headers: { cookie: stateCookie } }))).headers.get('location'), /connected/)
  assert.equal((await json(await get())).x.username, 'sweetie_station')

  await database.writeSocialSetting('x', { ...await database.readSocialSetting('x'), expiresAt: 0 })
  await start({ imageIds: ['1'], withClosing: false })
  await finish()
  assert.deepEqual(tokenCalls[1], { grant_type: 'refresh_token', refresh_token: 'rt-1' })
  assert.equal((await database.readSocialSetting('x')).refreshToken, 'rt-2')
})

test('settings never expose tokens, and the Instagram token renews', async () => {
  assert.doesNotMatch(await (await get()).text(), /accessToken|refreshToken|"at"/)
  assert.equal(await refreshInstagramToken(), true)
  assert.equal((await database.readSocialSetting('instagram')).token, 'ig-renewed')
})

test('without the paid API a thread waits in the queue until the skill reports it posted', async () => {
  const { markPosted, markPosting } = await import('../netlify/lib/x-thread.mjs')
  process.env.X_API_POSTING = ''
  try {
    await database.deleteSocialSetting('x')
    assert.equal((await json(await get())).x.configured, false)
    assert.equal((await start()).status, 201)
    assert.equal((await database.listWaitingXThreads()).length, 1)
    await markPosting('100', true)
    assert.equal((await json(await start())).code, 'exists')
    await assert.rejects(markPosted('100', 'https://evil.test/a/status/1'))
    await markPosted('100', 'https://x.com/sweetie_station/status/555')
    const { post: found } = await json(await get('?view=link&url=https://www.instagram.com/p/DhQTsWCGNN-/'))
    assert.deepEqual([found.thread.done, found.thread.url], [true, 'https://x.com/i/status/555'])
    assert.equal((await database.listWaitingXThreads()).length, 0)
    assert.equal(tweets.length, 0)
  } finally { process.env.X_API_POSTING = '1' }
})

test('without a token, a post saved from the browser is reviewed and queued with its own photos', async () => {
  const { importInstagramPost } = await import('../netlify/lib/instagram.mjs')
  const { loadImage } = await import('../netlify/lib/x-thread.mjs')
  Object.assign(process.env, { INSTAGRAM_ACCESS_TOKEN: '', X_API_POSTING: '' })
  try {
    const link = `?view=link&url=${encodeURIComponent('https://www.instagram.com/p/Dh-_1/?igsh=x')}`
    assert.equal((await json(await get(link))).code, 'ig_not_saved')
    const file = { id: '900', code: 'Dh-_1', owner: 'sweetie.station', caption: 'SALE', takenAt: 1797951038, skipped: 1, images: ['901', '902'].map((id) => ({ id, type: 'image/jpeg', data: Buffer.from(`photo ${id}`).toString('base64') })) }
    await assert.rejects(importInstagramPost({ ...file, owner: 'someone.else' }))
    await assert.rejects(importInstagramPost({ ...file, images: [{ id: '901', type: 'text/html', data: 'PGI+' }] }))
    await importInstagramPost(file)
    const { post: found } = await json(await get(link))
    assert.deepEqual([found.caption, found.images.length, found.skipped], ['SALE', 2, 1])
    const photo = await get(found.images[1].url.replace('/api/social', ''))
    assert.deepEqual([photo.headers.get('content-type'), await photo.text()], ['image/jpeg', 'photo 902'])
    assert.equal((await social(new Request(`${origin}${found.images[1].url}`))).status, 401)
    assert.equal((await start({ instagramId: '900', imageIds: ['902'], withClosing: false })).status, 201)
    const [{ parts }] = await database.listWaitingXThreads()
    assert.equal(await (await loadImage(parts[0].images[0])).text(), 'photo 902')
    assert.equal((await json(await get('?view=posts'))).posts[0].thread.parts.length, 1)
  } finally { Object.assign(process.env, { INSTAGRAM_ACCESS_TOKEN: 'ig-token', X_API_POSTING: '1' }) }
})

test('a saved video is reviewed with its cover, played in parts and queued for the browser', async () => {
  const { importInstagramPost } = await import('../netlify/lib/instagram.mjs')
  const { loadImage } = await import('../netlify/lib/x-thread.mjs')
  Object.assign(process.env, { INSTAGRAM_ACCESS_TOKEN: '', X_API_POSTING: '' })
  try {
    const base64 = (text) => Buffer.from(text).toString('base64')
    const file = { id: '910', code: 'DgX', owner: 'sweetie.station', caption: 'chiikawa', takenAt: 1797951038, skipped: 0, images: [{ id: '911', type: 'video/mp4', data: base64('0123456789'), cover: base64('cover') }] }
    await assert.rejects(importInstagramPost({ ...file, images: [{ ...file.images[0], cover: '' }] }))
    assert.deepEqual(await importInstagramPost(file), { id: '910', code: 'DgX', photos: 0, videos: 1, skippedVideos: 0 })
    const { post: found } = await json(await get('?view=link&url=https://www.instagram.com/reels/DgX/'))
    assert.deepEqual([found.images.length, found.thumbnail], [1, found.images[0].cover])
    const view = (url, headers = {}) => social(new Request(`${origin}${url}`, { headers: { cookie, ...headers } }))
    const cover = await view(found.images[0].cover)
    assert.deepEqual([cover.headers.get('content-type'), await cover.text()], ['image/jpeg', 'cover'])
    const part = await view(found.images[0].url, { range: 'bytes=2-4' })
    assert.deepEqual([part.status, part.headers.get('content-type'), part.headers.get('content-range'), await part.text()], [206, 'video/mp4', 'bytes 2-4/10', '234'])
    assert.equal((await view(found.images[0].url, { range: 'bytes=7-' })).headers.get('content-range'), 'bytes 7-9/10')
    assert.equal((await start({ instagramId: '910', imageIds: ['911'], withClosing: false })).status, 201)
    const [{ parts }] = await database.listWaitingXThreads()
    assert.equal((await loadImage(parts[0].images[0])).type, 'video/mp4')
    await database.writeSocialSetting('x', { accessToken: 'at', refreshToken: 'rt', expiresAt: Date.now() + 3_600_000, username: 'sweetie_station' })
    process.env.X_API_POSTING = '1'
    assert.equal((await json(await post({ action: 'step', instagramId: '910' }))).code, 'video_api')
  } finally { Object.assign(process.env, { INSTAGRAM_ACCESS_TOKEN: 'ig-token', X_API_POSTING: '1' }) }
})

test('a LINE ID with a dot does not become a mention of another X account', async () => {
  const { withoutWrongMentions } = await import('../netlify/lib/x-thread.mjs')
  assert.equal(withoutWrongMentions('line : @sweetie.station\nLINE:@sweetie.station'), 'line : @ sweetie.station\nLINE:@ sweetie.station')
  assert.equal(withoutWrongMentions('ทัก LINE OA @shop123 / Line ID： @shop'), 'ทัก LINE OA @ shop123 / Line ID： @ shop')
  for (const kept of ['@sweetie_station', 'ขอบคุณ @sweetie. แล้วเจอกัน', 'shop@mail.com', 'https://a.co/@b.c', '@ sweetie.station', 'online @sweetie_station', 'line : @ sweetie.station']) assert.equal(withoutWrongMentions(kept), kept)
  await start({ text: 'line : @sweetie.station' })
  const [{ parts }] = await database.listWaitingXThreads()
  assert.equal(parts[0].text, 'line : @ sweetie.station')
  assert.match(parts.at(-1).text, /LINE: @ sweetie\.station/)
})

test('a LINE ID is checked again right before X, also in threads queued earlier', async () => {
  const { checkLineIds, markPosting } = await import('../netlify/lib/x-thread.mjs')
  await database.createXThread('100', [{ text: 'LINE OA: @shop123', images: [], mediaIds: [], sending: false, postId: '' }])
  await assert.rejects(markPosting('100', true), /LINE ID/)
  const [{ parts }] = await database.listWaitingXThreads()
  assert.equal((await checkLineIds('100', parts)).count, 1)
  assert.equal((await database.listWaitingXThreads())[0].parts[0].text, 'LINE OA: @ shop123')
  await markPosting('100', true)
})

test('a saved post can be deleted with its waiting thread, but not while it is being posted', async () => {
  const { markPosted, markPosting } = await import('../netlify/lib/x-thread.mjs')
  Object.assign(process.env, { INSTAGRAM_ACCESS_TOKEN: '', X_API_POSTING: '' })
  try {
    const save = () => database.saveInstagramPost({ id: '900', code: 'x', caption: 'SALE', takenAt: 1797951038, skipped: 0, images: [{ id: '901', type: 'image/jpeg', data: Buffer.from('photo') }] })
    const queue = () => start({ instagramId: '900', imageIds: ['901'], withClosing: false })
    await save(); await queue()
    await markPosting('900', true)
    assert.equal((await json(await post({ action: 'remove', instagramId: '900' }))).code, 'posting')
    await markPosting('900', false)
    assert.equal((await post({ action: 'remove', instagramId: '900' })).status, 200)
    assert.deepEqual([database.state.instagramPosts.has('900'), database.state.instagramPhotos.has('901'), database.state.xThreads.has('900')], [false, false, false])
    await save(); await queue()
    await markPosted('900', 'https://x.com/sweetie_station/status/5')
    await post({ action: 'remove', instagramId: '900' })
    assert.equal(database.state.xThreads.has('900'), true)
  } finally { Object.assign(process.env, { INSTAGRAM_ACCESS_TOKEN: 'ig-token', X_API_POSTING: '1' }) }
})

test('the hashtag set follows the caption', async () => {
  const [{ suggestHashtagSet }, { DEFAULT_TEMPLATE: { hashtagSets } }] = await Promise.all([import('../src/postToX.ts'), import('../netlify/lib/x-thread.mjs')])
  const pick = (caption) => hashtagSets[suggestHashtagSet(caption, hashtagSets)].name
  assert.deepEqual(['Starbucks x Pokémon', 'POP MART เช็คการ์ด', 'สินค้า chiikawa พร้อมส่ง', 'กิ๊บและยางมัดผม'].map(pick), ['POKEMON', 'POP MART', 'CHIIKAWA', 'DEFAULT'])
})
