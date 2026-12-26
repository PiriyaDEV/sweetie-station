import { barcodesFromHook, trackShippedParcels } from '../lib/thailand-post.mjs'

const MAX_BODY = 1024 * 1024

// Public endpoint called by Thailand Post when a parcel's status changes. The call is only a hint: anyone could
// send one, so the status is read again from Thailand Post, and only for parcels of orders that are on their way.
export default async function handler(request) {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { allow: 'POST' } })
  const raw = await request.text()
  if (raw.length > MAX_BODY) return new Response('Too large', { status: 413 })
  let body
  try { body = JSON.parse(raw) } catch { return new Response('Bad request', { status: 400 }) }
  const barcodes = barcodesFromHook(body)
  if (barcodes.length) {
    try {
      await trackShippedParcels({ only: barcodes })
    } catch (error) {
      // The hourly run checks the parcel again.
      console.error('Parcel webhook failed.', error instanceof Error ? error.message : error)
    }
  }
  return new Response('OK', { status: 200 })
}
