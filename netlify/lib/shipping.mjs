import { randomUUID } from 'node:crypto'
import { getDatabasePool } from './database.mjs'

const API_BASE = 'https://trackapi.thailandpost.co.th/post/api/v1'
let tokenCache = { value: '', expiresAt: 0 }

export async function getThailandPostToken({ apiKey = process.env.THAILAND_POST_API_KEY, fetchImpl = fetch } = {}) {
  if (!apiKey) throw new Error('Thailand Post API is not configured.')
  if (tokenCache.value && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.value
  const response = await fetchImpl(`${API_BASE}/authenticate/token`, {
    method: 'POST',
    headers: { Authorization: `Token ${apiKey}`, 'Content-Type': 'application/json' },
  })
  if (!response.ok) throw new Error(`Thailand Post token request failed (${response.status}).`)
  const data = await response.json()
  const token = data.token || data.access_token
  if (!token) throw new Error('Thailand Post did not return an access token.')
  // `expire` is a timestamp string such as "2026-12-30 11:31:08+07:00"; fall back to one hour.
  const expiresAt = Date.parse(String(data.expire ?? '').replace(' ', 'T'))
  tokenCache = { value: token, expiresAt: Number.isFinite(expiresAt) ? expiresAt : Date.now() + 3600_000 }
  return token
}

export function resetThailandPostTokenForTests() { tokenCache = { value: '', expiresAt: 0 } }

export async function fetchThailandPostTracking(barcode, { fetchImpl = fetch, apiKey = process.env.THAILAND_POST_API_KEY } = {}) {
  const token = await getThailandPostToken({ apiKey, fetchImpl })
  const response = await fetchImpl(`${API_BASE}/track`, {
    method: 'POST',
    headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'all', language: 'TH', barcode: [barcode] }),
  })
  if (!response.ok) throw new Error(`Thailand Post tracking failed (${response.status}).`)
  return response.json()
}

export function thailandPostPublicUrl(barcode) {
  return `https://track.thailandpost.co.th/?trackNumber=${encodeURIComponent(barcode)}`
}

export function isThailandPostBarcode(value) {
  // S10 / UPU format used by EMS and registered mail, e.g. EF582568151TH.
  return /^[A-Z]{2}\d{9}TH$/.test(String(value ?? '').toUpperCase())
}

export function extractTrackingEvents(payload, barcode) {
  const items = payload?.response?.items ?? payload?.items ?? {}
  const source = Array.isArray(items) ? items : items[barcode] ?? items[String(barcode).toUpperCase()] ?? Object.values(items)[0] ?? []
  const rows = Array.isArray(source) ? source : Array.isArray(source?.events) ? source.events : []
  return rows.map((event) => ({
    statusCode: String(event.status ?? event.status_code ?? ''),
    statusText: String(event.status_description ?? event.status_detail ?? event.description ?? ''),
    location: [event.location, event.postcode].filter(Boolean).join(' '),
    eventAt: parseThailandPostDate(event.status_date ?? event.statusDate ?? event.date),
  })).filter((event) => event.statusText || event.statusCode)
}

// Thailand Post returns "26/10/2562 10:00:44+07:00" (Buddhist year in TH) or a Gregorian year in EN.
export function parseThailandPostDate(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value
  const text = String(value ?? '').trim()
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([+-]\d{2}:?\d{2})?$/.exec(text)
  if (match) {
    const [, day, month, rawYear, hour, minute, second = '0', offset = '+07:00'] = match
    const year = Number(rawYear) > 2400 ? Number(rawYear) - 543 : Number(rawYear)
    const zone = offset.includes(':') ? offset : `${offset.slice(0, 3)}:${offset.slice(3)}`
    const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}T${hour.padStart(2, '0')}:${minute}:${second.padStart(2, '0')}${zone}`
    const parsed = Date.parse(iso)
    if (Number.isFinite(parsed)) return parsed
  }
  const parsed = Date.parse(text)
  return Number.isFinite(parsed) ? parsed : 0
}

const trackingCache = new Map()
const CACHE_MS = 10 * 60 * 1000

// Live lookup with a short cache so the public page cannot burn through the API quota.
export async function lookupThailandPost(barcode, { fetchImpl = fetch } = {}) {
  const key = String(barcode).toUpperCase()
  const cached = trackingCache.get(key)
  if (cached && cached.at > Date.now() - CACHE_MS) return cached.events
  const payload = await fetchThailandPostTracking(key, { fetchImpl })
  const events = extractTrackingEvents(payload, key).sort((a, b) => b.eventAt - a.eventAt)
  trackingCache.set(key, { at: Date.now(), events })
  if (trackingCache.size > 500) trackingCache.delete(trackingCache.keys().next().value)
  return events
}

export async function refreshThailandPostTracking(orderCode, { fetchImpl = fetch } = {}) {
  const db = getDatabasePool()
  const result = await db.query('SELECT id,tracking_number FROM store_orders WHERE order_code=$1', [String(orderCode).toUpperCase()])
  const order = result.rows[0]
  if (!order?.tracking_number) return []
  const events = await lookupThailandPost(order.tracking_number, { fetchImpl })
  for (const event of events) {
    await db.query(
      `INSERT INTO shipping_tracking_events (id,order_id,provider,status_code,status_text,location,event_at,recorded_at)
       VALUES ($1,$2,'Thailand Post',$3,$4,$5,$6,$7)
       ON CONFLICT (order_id,provider,status_code,event_at,status_text) DO NOTHING`,
      [randomUUID(), order.id, event.statusCode, event.statusText, event.location, event.eventAt, Date.now()],
    )
  }
  // Mark delivered automatically when Thailand Post reports successful delivery (status 501).
  if (events.some((event) => event.statusCode === '501')) {
    await db.query("UPDATE store_orders SET order_status='delivered',updated_at=$2 WHERE id=$1 AND order_status='shipped'", [order.id, Date.now()])
  }
  return events
}
