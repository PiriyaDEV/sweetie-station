import { randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { getDatabasePool } from './database.mjs'

const scrypt = promisify(scryptCallback)
const PASSWORD_HASH_BYTES = 64

export async function hashPassword(password) {
  const salt = randomUUID().replaceAll('-', '')
  const derived = await scrypt(password, salt, PASSWORD_HASH_BYTES)
  return `scrypt$${salt}$${Buffer.from(derived).toString('hex')}`
}

export async function verifyPassword(password, encoded) {
  if (typeof encoded !== 'string') return false
  const [algorithm, salt, expectedHex] = encoded.split('$')
  if (algorithm !== 'scrypt' || !salt || !/^[a-f0-9]{128}$/i.test(expectedHex ?? '')) return false
  const actual = Buffer.from(await scrypt(password, salt, PASSWORD_HASH_BYTES))
  const expected = Buffer.from(expectedHex, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export async function findAdminByEmail(email) {
  const result = await getDatabasePool().query(
    `SELECT id, email, display_name AS "displayName", password_hash AS "passwordHash", role,
            is_active AS "isActive", must_change_password AS "mustChangePassword", created_at AS "createdAt"
       FROM admin_users WHERE lower(email) = lower($1) LIMIT 1`,
    [email],
  )
  return result.rows[0] ?? null
}

export async function getAdminById(id) {
  const result = await getDatabasePool().query(
    `SELECT id, email, display_name AS "displayName", role, is_active AS "isActive", must_change_password AS "mustChangePassword"
       FROM admin_users WHERE id = $1 LIMIT 1`,
    [id],
  )
  return result.rows[0] ?? null
}

export async function countAdminUsers() {
  const result = await getDatabasePool().query('SELECT COUNT(*)::int AS count FROM admin_users')
  return Number(result.rows[0]?.count ?? 0)
}

export async function createAdminUser({ email, displayName, password, role = 'staff' }) {
  const id = randomUUID()
  const now = Date.now()
  const passwordHash = await hashPassword(password)
  const result = await getDatabasePool().query(
    `INSERT INTO admin_users (id, email, display_name, password_hash, role, created_at, updated_at)
     VALUES ($1, lower($2), $3, $4, $5, $6, $6)
     RETURNING id, email, display_name AS "displayName", role, is_active AS "isActive", must_change_password AS "mustChangePassword", created_at AS "createdAt"`,
    [id, email, displayName, passwordHash, role, now],
  )
  return result.rows[0]
}

export async function resolveAdminSession(request) {
  const { hasValidSession } = await import('./session.mjs')
  const session = hasValidSession(request)
  if (!session) return null
  if (session.userId) {
    const user = await getAdminById(session.userId)
    return user?.isActive ? user : null
  }

  // Keep the environment-based account available only until an owner has claimed the store.
  const legacyUsername = process.env.SWEETIE_ADMIN_USERNAME || 'admin'
  if (session.username !== legacyUsername) return null
  try {
    if (await countAdminUsers() > 0) return null
  } catch {
    // Older deployments may not have run the account migration yet.
  }
  return { id: 'legacy', email: legacyUsername, displayName: legacyUsername, role: 'owner', isActive: true }
}

export function canManageTeam(user) {
  return user?.role === 'owner' || user?.role === 'admin'
}

export function canManageCatalog(user) {
  return user?.role === 'owner' || user?.role === 'admin'
}
