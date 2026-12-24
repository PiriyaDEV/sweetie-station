import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { listWaitingXThreads } from '../netlify/lib/database.mjs'
import { importInstagramPost } from '../netlify/lib/instagram.mjs'
import { checkLineIds, loadImage, markPosted, markPosting } from '../netlify/lib/x-thread.mjs'
import { resolveDatabaseConnectionString } from './sync-master-to-db.mjs'

// The queue behind the post-to-x skill. Prints JSON; the photos and videos are saved in .post-to-x/ so the browser can attach them.
//   npm run -s x:queue -- receive [count]           wait for that many Instagram posts (default 1) from save-instagram-post.js and save them for review
//   npm run -s x:queue -- import <file>             the same, from a file
//   npm run -s x:queue -- next                      the oldest waiting thread, with its photos downloaded
//   npm run -s x:queue -- posting <id>              right before pressing Post
//   npm run -s x:queue -- not-posted <id>           the thread is certainly not on X
//   npm run -s x:queue -- done <id> <link to X>     the thread is live
// Every "next" and "posting" checks that no LINE ID turns into a mention of another X account.
// Add --target local to use the local database instead of the live one.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const FOLDER = join(ROOT, '.post-to-x')
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'video/mp4': 'mp4' }

async function next() {
  const waiting = await listWaitingXThreads()
  if (!waiting.length) return { waiting: 0 }
  const [{ instagramId, parts: planned }] = waiting
  const { parts, count } = await checkLineIds(instagramId, planned)
  await rm(FOLDER, { recursive: true, force: true })
  await mkdir(FOLDER, { recursive: true })
  const posts = await Promise.all(parts.map(async (part, index) => ({
    text: part.text,
    photos: await Promise.all(part.images.map(async (image, number) => {
      const blob = await loadImage(image, (path) => readFile(join(ROOT, 'public', path)))
      const file = join(FOLDER, `post-${index + 1}-photo-${number + 1}.${EXTENSIONS[blob.type] ?? 'jpg'}`)
      await writeFile(file, Buffer.from(await blob.arrayBuffer()))
      return file
    })),
  })))
  return { waiting: waiting.length, id: instagramId, mayAlreadyBePosted: Boolean(parts[0].sending), lineIdsCorrected: count, posts }
}

async function importFile(file) {
  const result = await importInstagramPost(JSON.parse(await readFile(file, 'utf8')))
  await rm(file)
  return result
}

/** Listens on this computer only, for posts sent to a secret address. Stops after the last one, or when three minutes pass without one. */
function receive(count) {
  const saved = []
  const path = `/${randomBytes(24).toString('hex')}`
  return new Promise((resolvePost, reject) => {
    const server = createServer(async (request, response) => {
      const answer = (status, text) => response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', connection: 'close' }).end(text)
      if (request.method !== 'POST' || request.url !== path) return answer(404, 'Not found')
      try {
        const chunks = []
        let size = 0
        for await (const chunk of request) {
          size += chunk.length
          if (size > 80_000_000) throw new Error('This post is too large.')
          chunks.push(chunk)
        }
        const form = await new Response(Buffer.concat(chunks), { headers: { 'content-type': request.headers['content-type'] ?? '' } }).formData()
        await mkdir(FOLDER, { recursive: true })
        const file = join(FOLDER, `instagram-${randomBytes(4).toString('hex')}.json`)
        await writeFile(file, String(form.get('post')))
        const result = await importFile(file)
        answer(200, `Saved: ${result.photos} photos, ${result.videos} videos`)
        saved.push(result)
        response.on('close', () => { if (saved.length >= count) resolvePost(saved); else timer.refresh() })
      } catch (error) {
        answer(400, error.message)
        console.error(error.message)
      }
    })
    server.listen(0, '127.0.0.1', () => console.log(`Send to: http://127.0.0.1:${server.address().port}${path}`))
    const timer = setTimeout(() => reject(new Error(`Only ${saved.length} of ${count} posts arrived: ${saved.map((post) => post.code).join(', ')}`)), 180_000)
  })
}

const args = process.argv.slice(2)
const targetIndex = args.indexOf('--target')
const target = targetIndex < 0 ? 'production' : args.splice(targetIndex, 2)[1]
const [command, id, link] = args
try {
  if (!['receive', 'import', 'next', 'posting', 'not-posted', 'done'].includes(command) || (!['next', 'receive'].includes(command) && !id)) throw new Error('Use: receive | import <file> | next | posting <id> | not-posted <id> | done <id> <link>')
  process.env.NETLIFY_DB_URL = await resolveDatabaseConnectionString(target)
  let result = { ok: true }
  if (command === 'next') result = await next()
  else if (command === 'import') result = await importFile(resolve(id))
  else if (command === 'receive') result = await receive(Math.min(20, Number(id) || 1))
  else if (command === 'done') { await markPosted(id, link ?? ''); await rm(FOLDER, { recursive: true, force: true }) }
  else await markPosting(id, command === 'posting')
  console.log(JSON.stringify(result, null, 2))
  process.exit(0)
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
