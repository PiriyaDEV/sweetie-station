// Dev-only fake API so the UI can be previewed without Google Sheets or real credentials.
// Enabled with `npm run dev:mock`. Never bundled into the production build.
import type { Plugin } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'


// LINE OA contacts: about half have a profile photo. Some display names differ from the
// sheet name on purpose ("Pound 🐻" vs "pound") to exercise loose name matching.
const CONTACTS = [
  ['Pound 🐻', true], ['Ploy 🍓', true], ['mintyy', true], ['Mook 🎀', false], ['june.c', true], ['Nicha', false], ['Bow', true], ['Toey', false],
].map(([displayName, hasPhoto], index) => ({
  lineUserId: `U-mock-${index}`,
  displayName: String(displayName),
  pictureUrl: hasPhoto ? `/api/mock-avatar/${index}.svg` : '',
  updatedAt: Date.now(),
}))
const AVATAR_COLORS = ['#f4a3bf', '#a8d5f2', '#b9e3b2', '#ffd59e', '#cdb8f5', '#f7b7a3', '#9fd8d2', '#f2c1e0']

function avatarSvg(index: number) {
  const name = CONTACTS[index]?.displayName ?? '?'
  const letter = Array.from(name.replace(/[^\p{L}\p{N}]/gu, ''))[0]?.toUpperCase() ?? '?'
  const color = AVATAR_COLORS[index % AVATAR_COLORS.length]
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="${color}"/><circle cx="60" cy="48" r="22" fill="#fff" opacity=".85"/><path d="M20 118c4-26 20-38 40-38s36 12 40 38z" fill="#fff" opacity=".85"/><text x="60" y="56" text-anchor="middle" font-family="Arial" font-weight="700" font-size="24" fill="${color}">${letter}</text></svg>`
}

function json(response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  response.writeHead(status, { 'content-type': 'application/json', ...headers })
  response.end(JSON.stringify(body))
}

async function readBody(request: IncomingMessage) {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { return {} }
}

/** Posts as the post-to-x skill would save them. The mock never reads Instagram or posts to X. */
async function savedPosts() {
  const { readFile } = await import('node:fs/promises')
  const data = await Promise.all(['line-group', 'all-products'].map((name) => readFile(`public/post-x/${name}.jpg`)))
  const captions = ['ของเข้าใหม่วันนี้ค่ะ ✨', 'เปิดพรี! พวงกุญแจ Chiikawa Clinic 🏥', '🔥🔥CLEARANCE SALE🔥🔥\nSanrio ราคาดีม้ากกก แถมส่งฟรีไปเลย\n\nสอบถาม/สั่งซื้อ line : @sweetie.station']
  return captions.map((caption, index) => ({
    id: String(100 + index), code: `mock${index}`, caption, takenAt: Math.floor(Date.now() / 1000) - (2 - index) * 86_400, skipped: 0,
    images: Array.from({ length: [1, 3, 10][index] }, (_, photo) => ({ id: String(1000 * (index + 1) + photo), type: 'image/jpeg', data: data[photo % 2] })),
  }))
}

export function mockApi(): Plugin {
  let snapshot: Record<string, unknown> | null = null
  const csvByGid = new Map<string, string>()
  const savedAddresses = new Map<string, unknown>()
  const sentMessages: Record<string, unknown>[] = []
  let realLoaded: Promise<{ handlers: Record<string, (request: Request) => Promise<Response>>; cookie: string; origin: string }> | null = null
  const realFunctions = (server: { ssrLoadModule: (id: string) => Promise<Record<string, any>> }) => {
    realLoaded ??= (async () => {
      process.env.SWEETIE_ADMIN_USERNAME = 'mock-admin'
      process.env.SWEETIE_SESSION_SECRET = 'mock-session-secret'
      const [products, orders, contacts, sheets, social, session, database, memory] = await Promise.all([
        server.ssrLoadModule('/netlify/functions/products.mjs'),
        server.ssrLoadModule('/netlify/functions/orders.mjs'),
        server.ssrLoadModule('/netlify/functions/line-contacts.mjs'),
        server.ssrLoadModule('/netlify/functions/sheets.mjs'),
        server.ssrLoadModule('/netlify/functions/social.mjs'),
        server.ssrLoadModule('/netlify/lib/session.mjs'),
        server.ssrLoadModule('/netlify/lib/database.mjs'),
        server.ssrLoadModule('/tests/helpers/memory-database.mjs'),
      ])
      const adapter = memory.createMemoryDatabaseAdapter()
      const saveContactAddress = adapter.saveContactAddress?.bind(adapter)
      adapter.saveContactAddress = async (lineUserId: string, address: unknown) => { savedAddresses.set(lineUserId, address); return saveContactAddress ? saveContactAddress(lineUserId, address) : true }
      database.setDatabaseAdapterForTests(adapter)
      Object.assign(process.env, { INSTAGRAM_ACCESS_TOKEN: '', X_API_POSTING: '' })
      for (const post of await savedPosts()) await adapter.saveInstagramPost(post)
      return {
        handlers: { products: products.default, orders: orders.default, 'line-contacts': contacts.default, sheets: sheets.default, social: social.default },
        cookie: `sweetie_session=${session.createSessionToken('mock-admin', 'mock-session-secret')}`,
        origin: 'http://mock.local',
      }
    })()
    return realLoaded
  }
  return {
    name: 'sweetie-mock-api',
    apply: 'serve',
    configureServer(server) {
      const handle = async (request: IncomingMessage, response: ServerResponse, next: (error?: unknown) => void) => {
        const url = new URL(request.url ?? '/', 'http://localhost')
        if (!url.pathname.startsWith('/api/')) return next()
        const signedIn = /sweetie_mock=1/.test(request.headers.cookie ?? '')
        const method = request.method ?? 'GET'
        await new Promise((resolve) => setTimeout(resolve, 250))

        if (url.pathname === '/api/auth') {
          if (method === 'GET') return json(response, 200, { authenticated: signedIn })
          if (method === 'DELETE') return json(response, 200, { ok: true }, { 'set-cookie': 'sweetie_mock=; Path=/; Max-Age=0' })
          const body = await readBody(request)
          if (!body.username || !body.password) return json(response, 401, { error: 'Invalid' })
          return json(response, 200, { ok: true }, { 'set-cookie': 'sweetie_mock=1; Path=/; HttpOnly; SameSite=Lax' })
        }
        if (!signedIn && !url.pathname.startsWith('/api/mock-avatar/')) return json(response, 401, { error: 'Your session has expired. Please sign in again.' })

        if (url.pathname === '/api/data') {
          if (method === 'GET') return json(response, 200, { snapshot })
          snapshot = await readBody(request)
          return json(response, 200, { ok: true })
        }
        if (url.pathname === '/api/sheets') {
          if (method === 'POST') {
            const body = await readBody(request)
            const sheetId = String(900000000 + csvByGid.size)
            csvByGid.set(sheetId, 'วันที่,ชื่อไลน์,รายการ')
            return json(response, 201, { ok: true, sheet: { sheetId, title: body.name } })
          }
          // Order pages come from the real function, so orders saved in the mock show up on every screen.
          const real = await realFunctions(server)
          const result: Response = await real.handlers.sheets(new Request(`${real.origin}${url.pathname}${url.search}`, { headers: { cookie: real.cookie, origin: real.origin } }))
          response.writeHead(result.status, { 'content-type': 'application/json' })
          return response.end(await result.text())
        }
        // Stock, orders and saved addresses run the real Netlify functions against the in-memory test database.
        if (url.pathname === '/api/products' || url.pathname === '/api/social' || url.pathname === '/api/orders' || (url.pathname === '/api/line-contacts' && method === 'PUT')) {
          const real = await realFunctions(server)
          const body = method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(await readBody(request))
          const name = url.pathname.slice(5) as 'products' | 'orders' | 'line-contacts' | 'sheets' | 'social'
          const result: Response = await real.handlers[name](new Request(`${real.origin}${url.pathname}${url.search}`, { method, headers: { cookie: real.cookie, origin: real.origin, 'content-type': 'application/json' }, body }))
          response.writeHead(result.status, { 'content-type': result.headers.get('content-type') ?? 'application/json' })
          return response.end(Buffer.from(await result.arrayBuffer()))
        }
        if (url.pathname === '/api/line-chat') {
          if (method !== 'GET') {
            const body = await readBody(request)
            if (body.action !== 'send') return json(response, 200, { ok: true })
            const sent = { messageId: `admin-${body.clientId}`, lineUserId: body.userId, sender: 'admin', type: 'text', text: body.text, payload: {}, timestamp: Date.now() }
            sentMessages.push(sent)
            return json(response, 201, { ok: true, message: sent })
          }
          if (url.searchParams.get('content')) {
            const { readFile } = await import('node:fs/promises')
            response.writeHead(200, { 'content-type': 'image/png' })
            return response.end(await readFile(new URL('../src/assets/haul-category.png', import.meta.url)))
          }
          const contact = CONTACTS[1]
          const now = Date.now()
          const messages = [
            { messageId: 'm1', lineUserId: contact.lineUserId, sender: 'customer', type: 'text', text: 'สนใจกระเป๋าโบว์ชมพูค่ะ', payload: {}, timestamp: now - 600000 },
            { messageId: 'm2', lineUserId: contact.lineUserId, sender: 'admin', type: 'text', text: 'ได้เลยค่ะ ขอที่อยู่จัดส่งด้วยนะคะ', payload: {}, timestamp: now - 500000 },
            { messageId: 'm3', lineUserId: contact.lineUserId, sender: 'customer', type: 'text', text: 'คุณพลอย ทดสอบ\n081-234-5678\n12/3 ซอยทดสอบ ถนนตัวอย่าง แขวงทดลอง เขตจำลอง กรุงเทพฯ 10500', payload: {}, timestamp: now - 400000 },
            { messageId: 'm4', lineUserId: contact.lineUserId, sender: 'customer', type: 'image', text: '', payload: {}, timestamp: now - 300000 },
            // One photo per bank slip result.
            ...[
              { status: 'paid', amount: 300, orderId: 'local-slip', sheetId: 'sheet-900000000', orderLabel: 'Ploy 🍓 #1' },
              { status: 'valid', reason: 'amountMismatch', amount: 555 },
              { status: 'duplicate', amount: 300 },
              { status: 'unchecked' },
            ].map((slip, index) => ({ messageId: `slip${index}`, lineUserId: contact.lineUserId, sender: 'customer', type: 'image', text: '', payload: { slip }, timestamp: now - 200000 + index * 1000 })),
            ...sentMessages.filter((message) => message.lineUserId === contact.lineUserId),
          ]
          if (url.searchParams.get('userId')) return json(response, 200, { messages: url.searchParams.get('before') ? [] : messages, hasMore: false, contact })
          return json(response, 200, { threads: [{ lineUserId: contact.lineUserId, displayName: contact.displayName, pictureUrl: contact.pictureUrl, lastMessage: { text: messages[2].text, type: 'text', sender: 'customer', timestamp: messages[2].timestamp }, unreadCount: 1 }] })
        }
        if (url.pathname === '/api/tracking') {
          const barcode = url.searchParams.get('barcode') ?? ''
          const events = [
            { status: '301', description: 'อยู่ระหว่างการนำจ่าย', location: 'บางรัก 10500', at: '23/12/2569 08:40:00+07:00', receiver: '' },
            { status: '103', description: 'รับฝาก', location: 'ลาดพร้าว 10230', at: '22/12/2569 15:12:26+07:00', receiver: '' },
          ]
          return json(response, 200, { configured: true, parcel: { barcode, status: '301', description: events[0].description, location: events[0].location, eventAt: events[0].at, delivered: false, events, checkedAt: Date.now() } })
        }
        if (url.pathname === '/api/line-contacts') return json(response, 200, { contacts: CONTACTS.map((contact) => ({ ...contact, address: savedAddresses.get(contact.lineUserId) ?? null })) })
        const avatar = /^\/api\/mock-avatar\/(\d+)\.svg$/.exec(url.pathname)
        if (avatar) {
          response.writeHead(200, { 'content-type': 'image/svg+xml' })
          return response.end(avatarSvg(Number(avatar[1])))
        }
        return json(response, 404, { error: 'Not mocked' })
      }
      // A page that closes mid-request aborts its body; without this the rejection stops the dev server.
      server.middlewares.use((request, response, next) => {
        handle(request, response, next).catch((error) => { if (!request.destroyed) next(error) })
      })
    },
  }
}
