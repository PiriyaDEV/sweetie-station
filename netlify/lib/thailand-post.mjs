import { closeDeliveredOrder, getParcelTracking, listParcelsToTrack, saveParcelTracking } from './database.mjs'
import { notifyAdmins } from './push.mjs'

const API = 'https://trackapi.thailandpost.co.th/post/api/v1'
const DELIVERED = '501'
const MAX_PER_CALL = 100
const BARCODE = /^[A-Z]{2}\d{9}[A-Z]{2}$/

let cachedToken = null

export function isThaiPostBarcode(value) {
  return typeof value === 'string' && BARCODE.test(value.trim().toUpperCase())
}

async function accessToken(apiToken, fetchImpl) {
  if (cachedToken && cachedToken.apiToken === apiToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.token
  const response = await fetchImpl(`${API}/authenticate/token`, {
    method: 'POST',
    headers: { authorization: `Token ${apiToken}`, 'content-type': 'application/json' },
  })
  const body = await response.json().catch(() => null)
  if (!response.ok || typeof body?.token !== 'string') throw new Error(`Thailand Post sign-in failed (${response.status}).`)
  const expires = Date.parse(String(body.expire ?? '').replace(' ', 'T'))
  cachedToken = { apiToken, token: body.token, expires: Number.isFinite(expires) ? expires : Date.now() + 6 * 60 * 60 * 1000 }
  return body.token
}

/** Reads Thailand Post's answer into one record per barcode: latest status first in `events`. */
export function parcelsFromResponse(body, checkedAt = Date.now()) {
  const items = body?.response?.items
  if (!items || typeof items !== 'object') return []
  return Object.entries(items).map(([barcode, list]) => {
    const events = (Array.isArray(list) ? list : []).map((event) => ({
      status: String(event?.status ?? ''),
      description: String(event?.status_description ?? '').slice(0, 200),
      location: [event?.location, event?.postcode].filter(Boolean).join(' ').slice(0, 200),
      at: String(event?.status_date ?? '').slice(0, 40),
      receiver: String(event?.receiver_name ?? '').slice(0, 120),
    })).reverse()
    const latest = events[0]
    return {
      barcode,
      status: latest?.status ?? '',
      description: latest?.description ?? '',
      location: latest?.location ?? '',
      eventAt: latest?.at ?? '',
      delivered: events.some((event) => event.status === DELIVERED),
      events: events.slice(0, 30),
      checkedAt,
    }
  })
}

export async function fetchParcels(barcodes, apiToken, fetchImpl = fetch) {
  const token = await accessToken(apiToken, fetchImpl)
  const parcels = []
  for (let index = 0; index < barcodes.length; index += MAX_PER_CALL) {
    const response = await fetchImpl(`${API}/track`, {
      method: 'POST',
      headers: { authorization: `Token ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ status: 'all', language: 'TH', barcode: barcodes.slice(index, index + MAX_PER_CALL) }),
    })
    const body = await response.json().catch(() => null)
    if (!response.ok) throw new Error(`Thailand Post tracking failed (${response.status}).`)
    parcels.push(...parcelsFromResponse(body))
  }
  return parcels
}

/** Refreshes every shipped parcel, and closes orders whose parcel arrived and are fully paid. */
export async function trackShippedParcels({ apiToken = process.env.THAILAND_POST_TOKEN, fetchImpl = fetch } = {}) {
  if (!apiToken) return { checked: 0, closed: 0, configured: false }
  const parcels = (await listParcelsToTrack()).filter((parcel) => isThaiPostBarcode(parcel.barcode))
  if (!parcels.length) return { checked: 0, closed: 0, configured: true }
  const results = await fetchParcels([...new Set(parcels.map((parcel) => parcel.barcode))], apiToken, fetchImpl)
  let closed = 0
  for (const result of results) {
    if (!result.events.length) continue
    await saveParcelTracking(result)
    if (!result.delivered) continue
    for (const parcel of parcels.filter((item) => item.barcode === result.barcode)) {
      if (await closeDeliveredOrder(parcel.orderId)) {
        closed += 1
        await notifyAdmins({ type: 'parcel-delivered', title: 'พัสดุถึงลูกค้าแล้ว 📦', body: `${result.barcode} · ปิดออเดอร์ให้แล้ว`, url: `/admin/sheets/${encodeURIComponent(parcel.sheetId)}/orders/${encodeURIComponent(parcel.orderId)}` })
      }
    }
  }
  return { checked: results.length, closed, configured: true }
}

const FRESH_MS = 20 * 60 * 1000

/** One parcel's tracking for the order page, refreshed when older than 20 minutes. */
export async function parcelStatus(barcode, { apiToken = process.env.THAILAND_POST_TOKEN, fetchImpl = fetch, refresh = false } = {}) {
  const code = String(barcode ?? '').trim().toUpperCase()
  if (!isThaiPostBarcode(code)) return { configured: Boolean(apiToken), parcel: null, invalid: true }
  const stored = await getParcelTracking(code)
  if (!apiToken || (stored && !refresh && (stored.delivered || Date.now() - stored.checkedAt < FRESH_MS))) return { configured: Boolean(apiToken), parcel: stored }
  try {
    const [fresh] = await fetchParcels([code], apiToken, fetchImpl)
    if (fresh?.events.length) { await saveParcelTracking(fresh); return { configured: true, parcel: fresh } }
    return { configured: true, parcel: stored ?? { barcode: code, status: '', description: '', location: '', eventAt: '', delivered: false, events: [], checkedAt: Date.now() } }
  } catch (error) {
    console.error('Parcel tracking failed.', error instanceof Error ? error.message : error)
    return { configured: true, parcel: stored, failed: true }
  }
}

export function resetThaiPostTokenForTests() {
  cachedToken = null
}
