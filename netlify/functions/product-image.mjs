import { getStore } from '@netlify/blobs'

// Public, cacheable product photos uploaded from the admin catalog page.
export default async function handler(request) {
  if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 })
  const key = new URL(request.url).searchParams.get('key') || ''
  if (!/^products\/[\w-]{1,80}\.(png|jpg|webp)$/.test(key)) return new Response('Not found', { status: 404 })
  const store = getStore({ name: 'sweetie-product-images' })
  const result = await store.getWithMetadata(key, { type: 'arrayBuffer' })
  if (!result?.data) return new Response('Not found', { status: 404 })
  return new Response(result.data, {
    status: 200,
    headers: {
      'content-type': String(result.metadata?.mimeType || 'image/jpeg'),
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  })
}
