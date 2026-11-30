import { jsonResponse } from '../lib/session.mjs'
import { DuplicateSlipError, OrderInputError, createCustomerOrder, findPublicOrder, listStorefrontCatalog } from '../lib/commerce.mjs'
import { isThailandPostBarcode, lookupThailandPost, refreshThailandPostTracking, thailandPostPublicUrl } from '../lib/shipping.mjs'

function clientIp(request) {
  return request.headers.get('x-nf-client-connection-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
}

async function withTracking(order) {
  if (!order?.trackingNumber) return { ...order, trackingUrl: '', trackingNote: '' }
  const isThaiPost = /thailand|ems|ไปรษณีย์/i.test(order.shippingProvider) || isThailandPostBarcode(order.trackingNumber)
  if (!isThaiPost) return { ...order, trackingUrl: '', trackingNote: '' }
  const base = { ...order, shippingProvider: order.shippingProvider || 'Thailand Post', trackingUrl: thailandPostPublicUrl(order.trackingNumber) }
  if (!process.env.THAILAND_POST_API_KEY) return { ...base, trackingNote: 'manual' }
  try {
    if (order.source === 'store') {
      await refreshThailandPostTracking(order.orderCode)
      const refreshed = await findPublicOrder(order.orderCode)
      return { ...refreshed, shippingProvider: base.shippingProvider, trackingUrl: base.trackingUrl, trackingNote: 'live' }
    }
    const events = await lookupThailandPost(order.trackingNumber)
    return { ...base, trackingEvents: events.map((event) => ({ provider: 'Thailand Post', status: event.statusText, location: event.location, eventAt: event.eventAt })), trackingNote: 'live' }
  } catch {
    return { ...base, trackingNote: 'unavailable' }
  }
}

export default async function handler(request) {
  if (request.method === 'GET') {
    const url = new URL(request.url)
    const orderCode = url.searchParams.get('order')
    if (orderCode !== null) {
      try {
        const summary = await findPublicOrder(orderCode)
        if (!summary) return jsonResponse(404, { error: 'ไม่พบเลขออเดอร์นี้ กรุณาตรวจสอบอีกครั้ง (รูปแบบ SS-XXXX-XXXX)' })
        const { source: _source, ...order } = await withTracking(summary)
        return jsonResponse(200, { order })
      } catch {
        return jsonResponse(503, { error: 'ตรวจสอบสถานะไม่ได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง' })
      }
    }
    try {
      return jsonResponse(200, {
        ...(await listStorefrontCatalog()),
        payment: { promptPayId: process.env.STORE_PROMPTPAY_ID || '', accountName: process.env.STORE_PAYMENT_ACCOUNT_NAME || '', bankLabel: process.env.STORE_PAYMENT_BANK_LABEL || '' },
        shippingFee: Math.max(0, Number(process.env.STORE_SHIPPING_FEE) || 0),
      }, { 'cache-control': 'public, max-age=30' })
    } catch {
      return jsonResponse(503, { error: 'The storefront catalog is not available yet.' })
    }
  }

  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' }, { allow: 'GET, POST' })
  const size = Number(request.headers.get('content-length') || 0)
  if (size > 8 * 1024 * 1024) return jsonResponse(413, { error: 'The request is too large.' })
  let body
  try { body = await request.json() } catch { return jsonResponse(400, { error: 'Invalid order request.' }) }
  try {
    const result = await createCustomerOrder(body, { ip: clientIp(request) })
    return jsonResponse(201, result)
  } catch (error) {
    if (error instanceof DuplicateSlipError) return jsonResponse(409, { error: 'สลิปนี้ถูกใช้กับออเดอร์อื่นแล้ว กรุณาแนบสลิปใหม่' })
    if (error instanceof OrderInputError) return jsonResponse(/บ่อยเกินไป/.test(error.message) ? 429 : 400, { error: error.message })
    return jsonResponse(503, { error: 'ส่งคำสั่งซื้อไม่สำเร็จในขณะนี้ กรุณาลองใหม่อีกครั้ง' })
  }
}
