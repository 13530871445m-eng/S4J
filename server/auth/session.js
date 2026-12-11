import { createHash, randomBytes as nodeRandomBytes, randomUUID as nodeRandomUUID, timingSafeEqual } from 'node:crypto'

import { loadRolePermissions } from './permissions.js'

export const SESSION_COOKIE_NAME = 's4j_session'
const COOKIE_NAME = SESSION_COOKIE_NAME
const IDLE_TIMEOUT_MS = 30 * 60 * 1000
const ABSOLUTE_TIMEOUT_MS = 8 * 60 * 60 * 1000
const LAST_SEEN_WRITE_INTERVAL_MS = 60 * 1000

function sha256(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

function parseCookies(header = '') {
  const result = {}
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=')
    if (index <= 0) continue
    const key = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (key) result[key] = value
  }
  return result
}

export function serializeSessionCookie(token, { secure = false, maxAgeSeconds = 8 * 60 * 60 } = {}) {
  return [
    `${COOKIE_NAME}=${String(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`,
    secure ? 'Secure' : ''
  ].filter(Boolean).join('; ')
}

export function serializeExpiredSessionCookie({ secure = false } = {}) {
  return [
    `${COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    secure ? 'Secure' : ''
  ].filter(Boolean).join('; ')
}

function safeHashCompare(left, right) {
  const leftBuffer = Buffer.from(String(left), 'hex')
  const rightBuffer = Buffer.from(String(right), 'hex')
  return leftBuffer.length > 0 && leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

function mapUser(db, row) {
  return {
    id: row.user_id,
    username: row.username,
    displayName: row.display_name,
    roleId: row.role_id,
    isActive: Number(row.is_active) === 1,
    mustChangePassword: Number(row.must_change_password) === 1,
    permissions: loadRolePermissions(db, row.role_id)
  }
}

export function createSessionService(db, dependencies = {}) {
  const now = dependencies.now || (() => new Date().toISOString())
  const randomBytes = dependencies.randomBytes || nodeRandomBytes
  const randomUUID = dependencies.randomUUID || nodeRandomUUID
  const idleTimeoutMs = dependencies.idleTimeoutMs ?? IDLE_TIMEOUT_MS
  const absoluteTimeoutMs = dependencies.absoluteTimeoutMs ?? ABSOLUTE_TIMEOUT_MS

  function revokeRow(id, timestamp = now()) {
    db.prepare('UPDATE sessions SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?').run(timestamp, String(id))
  }

  return Object.freeze({
    create(user, req = {}) {
      if (!user?.id) throw new Error('Authenticated user is required')
      const timestamp = now()
      const expiresAt = new Date(Date.parse(timestamp) + absoluteTimeoutMs).toISOString()
      const token = randomBytes(32).toString('base64url')
      const csrfToken = randomBytes(32).toString('base64url')
      const id = randomUUID()
      db.prepare(`
        INSERT INTO sessions (
          id, user_id, token_hash, csrf_hash, created_at, last_seen_at,
          expires_at, revoked_at, user_agent
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)
      `).run(
        id,
        String(user.id),
        sha256(token),
        sha256(csrfToken),
        timestamp,
        timestamp,
        expiresAt,
        String(req.headers?.['user-agent'] || '').slice(0, 256)
      )
      const secure = Boolean(req.socket?.encrypted)
      return {
        token,
        csrfToken,
        cookie: serializeSessionCookie(token, { secure, maxAgeSeconds: Math.floor(absoluteTimeoutMs / 1000) }),
        session: { id, userId: String(user.id), createdAt: timestamp, lastSeenAt: timestamp, expiresAt }
      }
    },

    authenticate(req = {}) {
      const token = parseCookies(req.headers?.cookie)[COOKIE_NAME]
      if (!token) return null
      const row = db.prepare(`
        SELECT
          sessions.*,
          users.id AS user_id,
          users.username,
          users.display_name,
          users.role_id,
          users.is_active,
          users.must_change_password
        FROM sessions
        JOIN users ON users.id = sessions.user_id
        WHERE sessions.token_hash = ?
      `).get(sha256(token))
      if (!row || row.revoked_at || Number(row.is_active) !== 1) return null

      const timestamp = now()
      const nowMs = Date.parse(timestamp)
      const expired = nowMs >= Date.parse(row.expires_at)
        || nowMs - Date.parse(row.last_seen_at) >= idleTimeoutMs
      if (expired) {
        revokeRow(row.id, timestamp)
        return null
      }

      const lastSeenMs = Date.parse(row.last_seen_at)
      if (!Number.isFinite(lastSeenMs) || nowMs - lastSeenMs >= LAST_SEEN_WRITE_INTERVAL_MS) {
        db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(timestamp, row.id)
      }
      return {
        user: mapUser(db, row),
        session: {
          id: row.id,
          userId: row.user_id,
          csrfHash: row.csrf_hash,
          createdAt: row.created_at,
          lastSeenAt: timestamp,
          expiresAt: row.expires_at
        }
      }
    },

    verifyCsrf(req = {}, auth = null) {
      const csrfToken = String(req.headers?.['x-csrf-token'] || '')
      if (!csrfToken || !auth?.session?.csrfHash) return false
      return safeHashCompare(sha256(csrfToken), auth.session.csrfHash)
    },

    rotateCsrf(sessionId) {
      const csrfToken = randomBytes(32).toString('base64url')
      const result = db.prepare(`
        UPDATE sessions SET csrf_hash = ?
        WHERE id = ? AND revoked_at IS NULL
      `).run(sha256(csrfToken), String(sessionId || ''))
      return Number(result.changes) === 1 ? csrfToken : null
    },

    revoke(sessionId) {
      revokeRow(sessionId)
    },

    revokeUserSessions(userId) {
      return db.prepare(`
        UPDATE sessions SET revoked_at = COALESCE(revoked_at, ?)
        WHERE user_id = ?
      `).run(now(), String(userId))
    }
  })
}

export { ABSOLUTE_TIMEOUT_MS, COOKIE_NAME, IDLE_TIMEOUT_MS, parseCookies, sha256 }
