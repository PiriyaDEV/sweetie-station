import { randomUUID, timingSafeEqual } from 'node:crypto'
import { clearSessionCookie, createSessionToken, getSessionSecret, hasValidSession, jsonResponse, sameOriginRequest, sessionCookie, SESSION_TTL_SECONDS } from '../lib/session.mjs'
import { countAdminUsers, findAdminByEmail, hashPassword, resolveAdminSession, verifyPassword } from '../lib/admin-auth.mjs'
import { getDatabasePool } from '../lib/database.mjs'
import { writeAudit } from '../lib/commerce.mjs'

async function auditQuietly(entry) {
  try { await writeAudit(entry) } catch { /* Sign-in must not fail because the audit table is unavailable. */ }
}

function safeEquals(left, right) {
  const leftBytes = Buffer.from(String(left))
  const rightBytes = Buffer.from(String(right))
  return leftBytes.length === rightBytes.length && leftBytes.length > 0 && timingSafeEqual(leftBytes, rightBytes)
}

function validEmail(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

function validPassword(value) {
  return typeof value === 'string' && value.length >= 12 && value.length <= 200
}

export default async function handler(request) {
  const secret = getSessionSecret()
  if (!secret) return jsonResponse(503, { error: 'Authentication is not configured.' })

  if (request.method === 'GET') {
    try {
      const user = await resolveAdminSession(request)
      if (!user) {
        const setupRequired = await countAdminUsers().then((count) => count === 0).catch(() => false)
        return jsonResponse(401, { authenticated: false, setupRequired })
      }
      const isLegacy = user.id === 'legacy'
      const token = createSessionToken(user.email, secret, Date.now(), isLegacy ? {} : { userId: user.id, role: user.role })
      return jsonResponse(200, {
        authenticated: true,
        setupRequired: isLegacy,
        user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role, mustChangePassword: Boolean(user.mustChangePassword) },
        expiresIn: SESSION_TTL_SECONDS,
      }, { 'set-cookie': sessionCookie(request, token) })
    } catch (error) {
      // The legacy environment login is kept during the schema migration window.
      const session = hasValidSession(request)
      const legacyUsername = process.env.SWEETIE_ADMIN_USERNAME || 'admin'
      if (session?.username === legacyUsername) {
        const token = createSessionToken(legacyUsername, secret)
        return jsonResponse(200, { authenticated: true, setupRequired: true, user: { id: 'legacy', email: legacyUsername, displayName: legacyUsername, role: 'owner' }, expiresIn: SESSION_TTL_SECONDS }, { 'set-cookie': sessionCookie(request, token) })
      }
      return jsonResponse(503, { error: error instanceof Error ? error.message : 'Account service is unavailable.' })
    }
  }

  if (request.method !== 'POST' && request.method !== 'DELETE') return jsonResponse(405, { error: 'Method not allowed.' }, { allow: 'GET, POST, DELETE' })
  if (!sameOriginRequest(request)) return jsonResponse(403, { error: 'Requests must come from this site.' })

  if (request.method === 'DELETE') {
    return jsonResponse(200, { authenticated: false }, { 'set-cookie': clearSessionCookie(request) })
  }

  let body
  try { body = await request.json() } catch { return jsonResponse(400, { error: 'Invalid login request.' }) }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonResponse(400, { error: 'Invalid request.' })

  if (body.action === 'register_owner') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const displayName = typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 120) : ''
    if (!validEmail(email) || !displayName || !validPassword(body.password)) {
      return jsonResponse(400, { error: 'Provide a valid email, owner name, and a password with at least 12 characters.' })
    }
    try {
      const db = getDatabasePool()
      const client = await db.connect()
      let user
      try {
        await client.query('BEGIN')
        await client.query("SELECT pg_advisory_xact_lock(hashtext('sweetie-station-first-owner'))")
        const countResult = await client.query('SELECT COUNT(*)::int AS count FROM admin_users')
        if (Number(countResult.rows[0]?.count ?? 0) > 0) {
          await client.query('ROLLBACK')
          return jsonResponse(409, { error: 'An owner account has already been registered. Ask the owner to invite you.' })
        }
        const id = randomUUID()
        const now = Date.now()
        const passwordHash = await hashPassword(body.password)
        const insert = await client.query(
          `INSERT INTO admin_users (id,email,display_name,password_hash,role,created_at,updated_at)
           VALUES ($1,lower($2),$3,$4,'owner',$5,$5)
           RETURNING id,email,display_name AS "displayName",role,is_active AS "isActive"`,
          [id, email, displayName, passwordHash, now],
        )
        user = insert.rows[0]
        await client.query('COMMIT')
        await auditQuietly({ user, action: 'register_owner', entityType: 'admin_user', entityId: user.id, afterData: { email: user.email, displayName: user.displayName } })
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {})
        throw error
      } finally {
        client.release()
      }
      const token = createSessionToken(user.email, secret, Date.now(), { userId: user.id, role: user.role })
      return jsonResponse(201, { authenticated: true, setupRequired: false, user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role } }, { 'set-cookie': sessionCookie(request, token) })
    } catch (error) {
      if (error?.code === '23505') return jsonResponse(409, { error: 'That email is already registered.' })
      return jsonResponse(503, { error: 'Could not register the store owner. Make sure the database migration has been applied.' })
    }
  }

  const emailOrUsername = typeof body.email === 'string' ? body.email.trim() : typeof body.username === 'string' ? body.username.trim() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  try {
    const adminCount = await countAdminUsers()
    if (adminCount > 0) {
      if (!validEmail(emailOrUsername)) return jsonResponse(401, { error: 'Incorrect email or password.' })
      const user = await findAdminByEmail(emailOrUsername)
      if (!user?.isActive || !(await verifyPassword(password, user.passwordHash))) return jsonResponse(401, { error: 'Incorrect email or password.' })
      await auditQuietly({ user, action: 'login', entityType: 'admin_user', entityId: user.id })
      const token = createSessionToken(user.email, secret, Date.now(), { userId: user.id, role: user.role })
      return jsonResponse(200, { authenticated: true, user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role, mustChangePassword: Boolean(user.mustChangePassword) }, expiresIn: SESSION_TTL_SECONDS }, { 'set-cookie': sessionCookie(request, token) })
    }
  } catch {
    // Fall through to the legacy environment credentials only before account setup.
  }

  const adminPassword = process.env.SWEETIE_ADMIN_PASSWORD || ''
  const adminUsername = process.env.SWEETIE_ADMIN_USERNAME || 'admin'
  const legacyEmailMatch = emailOrUsername === adminUsername || emailOrUsername.toLowerCase() === adminUsername.toLowerCase()
  if (!adminPassword || !legacyEmailMatch || !safeEquals(password, adminPassword)) return jsonResponse(401, { error: 'Incorrect email or password.' })
  const token = createSessionToken(adminUsername, secret)
  return jsonResponse(200, { authenticated: true, setupRequired: true, user: { id: 'legacy', email: adminUsername, displayName: adminUsername, role: 'owner' }, expiresIn: SESSION_TTL_SECONDS }, { 'set-cookie': sessionCookie(request, token) })
}
