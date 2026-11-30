import assert from 'node:assert/strict'
import test from 'node:test'

process.env.SWEETIE_SESSION_SECRET ||= 'synthetic-session-secret'
const { makePublicOrderCode, normalizeOrderCode, adminOrderAuditSnapshot } = await import('../netlify/lib/commerce.mjs')
const { extractTrackingEvents, isThailandPostBarcode, parseThailandPostDate, thailandPostPublicUrl } = await import('../netlify/lib/shipping.mjs')
const { decryptCredentials, encryptCredentials } = await import('../netlify/lib/channels.mjs')

test('public order codes use SS-XXXX-XXXX with unambiguous characters', () => {
  for (let index = 0; index < 200; index += 1) {
    const code = makePublicOrderCode()
    assert.match(code, /^SS-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
  }
  assert.equal(makePublicOrderCode(Buffer.alloc(5)), 'SS-0000-0000')
})

test('order code input is normalized from casual typing', () => {
  assert.equal(normalizeOrderCode('ss 7k3m 9qx2'), 'SS-7K3M-9QX2')
  assert.equal(normalizeOrderCode('SS7K3M9QX2'), 'SS-7K3M-9QX2')
  assert.equal(normalizeOrderCode('7k3m-9qx2'), 'SS-7K3M-9QX2')
  assert.equal(normalizeOrderCode('SS-OIL0-0000'), 'SS-0110-0000')
  assert.equal(normalizeOrderCode('SS-123'), '')
  assert.equal(normalizeOrderCode(''), '')
})

test('Thailand Post dates parse Buddhist and Gregorian years in Bangkok time', () => {
  assert.equal(parseThailandPostDate('26/10/2562 10:00:44+07:00'), Date.parse('2019-10-26T10:00:44+07:00'))
  assert.equal(parseThailandPostDate('26/10/2019 10:00:44+07:00'), Date.parse('2019-10-26T10:00:44+07:00'))
  assert.equal(parseThailandPostDate('5/1/2569 9:05'), Date.parse('2026-01-05T09:05:00+07:00'))
  assert.equal(parseThailandPostDate('not a date'), 0)
})

test('Thailand Post track payload is converted into events', () => {
  const payload = { response: { items: { EF582568151TH: [
    { barcode: 'EF582568151TH', status: '103', status_description: 'รับฝาก', status_date: '19/07/2562 18:12:26+07:00', location: 'บางรัก', postcode: '10500' },
    { barcode: 'EF582568151TH', status: '501', status_description: 'นำจ่ายสำเร็จ', status_date: '20/07/2562 11:02:00+07:00', location: 'ลาดพร้าว', postcode: '10230' },
  ] } }, message: 'successful', status: true }
  const events = extractTrackingEvents(payload, 'EF582568151TH')
  assert.equal(events.length, 2)
  assert.deepEqual(events[1], { statusCode: '501', statusText: 'นำจ่ายสำเร็จ', location: 'ลาดพร้าว 10230', eventAt: Date.parse('2019-07-20T11:02:00+07:00') })
  assert.equal(isThailandPostBarcode('ef582568151th'), true)
  assert.equal(isThailandPostBarcode('KERRY123'), false)
  assert.match(thailandPostPublicUrl('EF582568151TH'), /trackNumber=EF582568151TH$/)
})

test('channel credentials round-trip through AES-GCM and reject tampering', () => {
  const sealed = encryptCredentials({ pageId: '123', pageAccessToken: 'secret-token' })
  assert.doesNotMatch(sealed, /secret-token/)
  assert.deepEqual(decryptCredentials(sealed), { pageId: '123', pageAccessToken: 'secret-token' })
  const parts = sealed.split('.')
  parts[3] = parts[3].slice(0, -2) + (parts[3].endsWith('AA') ? 'BB' : 'AA')
  assert.deepEqual(decryptCredentials(parts.join('.')), {})
  assert.deepEqual(decryptCredentials(''), {})
})

test('admin order audit snapshot keeps only comparable fields', () => {
  assert.equal(adminOrderAuditSnapshot(null), null)
  assert.deepEqual(adminOrderAuditSnapshot({ order_code: 'SS-AAAA-BBBB', customer_name: 'A', payment_status: 'มัดจำ', total_sales: '500', quantity: '2', lines: [{}] }), {
    orderCode: 'SS-AAAA-BBBB', customerName: 'A', lineName: '', paymentStatus: 'มัดจำ', shippingStatus: '', totalSales: 500, bankTotal: 0, trackingNumber: '', itemCount: 2,
  })
})
