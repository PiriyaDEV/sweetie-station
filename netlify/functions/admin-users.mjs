import { randomBytes } from 'node:crypto'
import { getSessionSecret, jsonResponse, sessionCookie, createSessionToken, sameOriginRequest } from '../lib/session.mjs'
import { canManageTeam, hashPassword, resolveAdminSession } from '../lib/admin-auth.mjs'
import { getDatabasePool } from '../lib/database.mjs'
import { writeAudit } from '../lib/commerce.mjs'

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default async function handler(request) {
  const user = await resolveAdminSession(request)
  if (!user) return jsonResponse(401, { error: 'Please sign in.' })
  const secret = getSessionSecret()
  const token = createSessionToken(user.email, secret, Date.now(), user.id === 'legacy' ? {} : { userId: user.id, role: user.role })
  const headers = { 'set-cookie': sessionCookie(request, token) }
  if (request.method === 'GET') {
    if (!canManageTeam(user)) return jsonResponse(403, { error: 'You do not have permission to view the team.' }, headers)
    try {
      const result = await getDatabasePool().query(
        `SELECT id,email,display_name AS "displayName",role,is_active AS "isActive",must_change_password AS "mustChangePassword",created_at AS "createdAt"
           FROM admin_users ORDER BY created_at`,
      )
      return jsonResponse(200, { users: result.rows }, headers)
    } catch { return jsonResponse(503, { error: 'Could not load team accounts.' }, headers) }
  }
  if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed.' }, { ...headers, allow: 'GET, POST' })
  if (!sameOriginRequest(request)) return jsonResponse(403, { error: 'Requests must come from this site.' }, headers)
  let body
  try { body = await request.json() } catch { return jsonResponse(400, { error: 'Invalid team request.' }, headers) }
  const db = getDatabasePool()
  try {
    if (body?.action === 'change_own_password') {
      if (user.id === 'legacy') return jsonResponse(400, { error: 'Sign in using an owner account before changing a password.' }, headers)
      const password = String(body.newPassword ?? '')
      if (password.length < 12 || password.length > 200) return jsonResponse(400, { error: 'Password must be at least 12 characters.' }, headers)
      const passwordHash = await hashPassword(password)
      await db.query('UPDATE admin_users SET password_hash=$1,must_change_password=FALSE,updated_at=$2 WHERE id=$3', [passwordHash, Date.now(), user.id])
      await writeAudit({ user, action: 'change_password', entityType: 'admin_user', entityId: user.id })
      return jsonResponse(200, { ok: true }, headers)
    }
    if (!canManageTeam(user)) return jsonResponse(403, { error: 'You do not have permission to manage team accounts.' }, headers)
    if (body?.action === 'create') {
      const email = String(body.email ?? '').trim().toLowerCase()
      const displayName = String(body.displayName ?? '').trim().slice(0, 120)
      const role = body.role === 'admin' && user.role === 'owner' ? 'admin' : 'staff'
      if (!emailPattern.test(email) || !displayName) return jsonResponse(400, { error: 'A valid email and display name are required.' }, headers)
      const temporaryPassword = randomBytes(18).toString('base64url')
      const hash = await hashPassword(temporaryPassword)
      const now = Date.now()
      const result = await db.query(
        `INSERT INTO admin_users (id,email,display_name,password_hash,role,is_active,must_change_password,created_at,updated_at)
         VALUES (gen_random_uuid()::text,lower($1),$2,$3,$4,TRUE,TRUE,$5,$5)
         RETURNING id,email,display_name AS "displayName",role,is_active AS "isActive",must_change_password AS "mustChangePassword",created_at AS "createdAt"`,
        [email, displayName, hash, role, now],
      )
      await writeAudit({ user, action: 'create', entityType: 'admin_user', entityId: result.rows[0].id, afterData: { email, displayName, role } })
      return jsonResponse(201, { user: result.rows[0], temporaryPassword }, headers)
    }
    if (body?.action === 'set_active') {
      if (user.role !== 'owner') return jsonResponse(403, { error: 'Only the owner can deactivate team accounts.' }, headers)
      const targetId = String(body.userId ?? '')
      if (!targetId || targetId === user.id) return jsonResponse(400, { error: 'You cannot deactivate your own owner account.' }, headers)
      const before = (await db.query('SELECT id,email,display_name AS "displayName",role,is_active AS "isActive" FROM admin_users WHERE id=$1', [targetId])).rows[0]
      if (!before || before.role === 'owner') return jsonResponse(404, { error: 'Team account not found.' }, headers)
      const result = await db.query('UPDATE admin_users SET is_active=$1,updated_at=$2 WHERE id=$3 RETURNING id,email,display_name AS "displayName",role,is_active AS "isActive"', [body.isActive === true, Date.now(), targetId])
      await writeAudit({ user, action: body.isActive === true ? 'activate' : 'deactivate', entityType: 'admin_user', entityId: targetId, beforeData: before, afterData: result.rows[0] })
      return jsonResponse(200, { user: result.rows[0] }, headers)
    }
    if (body?.action === 'set_role') {
      if (user.role !== 'owner') return jsonResponse(403, { error: 'Only the owner can change roles.' }, headers)
      const targetId = String(body.userId ?? '')
      const role = body.role === 'admin' ? 'admin' : 'staff'
      const before = (await db.query('SELECT id,email,role FROM admin_users WHERE id=$1', [targetId])).rows[0]
      if (!before || before.role === 'owner') return jsonResponse(404, { error: 'Team account not found.' }, headers)
      await db.query('UPDATE admin_users SET role=$1,updated_at=$2 WHERE id=$3', [role, Date.now(), targetId])
      await writeAudit({ user, action: 'change_role', entityType: 'admin_user', entityId: targetId, beforeData: { email: before.email, role: before.role }, afterData: { email: before.email, role } })
      return jsonResponse(200, { ok: true }, headers)
    }
    if (body?.action === 'reset_password') {
      const targetId = String(body.userId ?? '')
      const target = (await db.query('SELECT id,email,role FROM admin_users WHERE id=$1', [targetId])).rows[0]
      if (!target || target.role === 'owner' || target.id === user.id) return jsonResponse(404, { error: 'Team account not found.' }, headers)
      if (target.role === 'admin' && user.role !== 'owner') return jsonResponse(403, { error: 'Only the owner can reset an admin password.' }, headers)
      const temporaryPassword = randomBytes(18).toString('base64url')
      await db.query('UPDATE admin_users SET password_hash=$1,must_change_password=TRUE,updated_at=$2 WHERE id=$3', [await hashPassword(temporaryPassword), Date.now(), targetId])
      await writeAudit({ user, action: 'reset_password', entityType: 'admin_user', entityId: targetId, afterData: { email: target.email } })
      return jsonResponse(200, { temporaryPassword }, headers)
    }
    return jsonResponse(400, { error: 'Unsupported team action.' }, headers)
  } catch (error) {
    if (error?.code === '23505') return jsonResponse(409, { error: 'มีบัญชีที่ใช้อีเมลนี้อยู่แล้ว' }, headers)
    return jsonResponse(503, { error: 'Could not update team accounts.' }, headers)
  }
}
