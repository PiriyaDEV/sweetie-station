import { finishXConnection } from '../lib/x.mjs'

// X sends the admin's browser back here after they allow access. The one-time state cookie proves the same browser started it.
export default async function handler(request) {
  const params = new URL(request.url).searchParams
  const state = params.get('state') ?? ''
  const cookie = /(?:^|;\s*)sweetie_x_state=([\w-]+)/.exec(request.headers.get('cookie') ?? '')?.[1]
  let result = 'failed'
  if (params.get('code') && state && cookie === state) {
    try {
      await finishXConnection(params.get('code'), state)
      result = 'connected'
    } catch (error) {
      console.error('Connecting to X failed.', error instanceof Error ? error.message : error)
    }
  }
  return new Response(null, { status: 302, headers: { location: `/admin/post-x?x=${result}`, 'cache-control': 'no-store', 'set-cookie': 'sweetie_x_state=; HttpOnly; SameSite=Lax; Path=/api/x-auth; Max-Age=0' } })
}
