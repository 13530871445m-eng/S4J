import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import { initializeAuthSchema } from '../auth/schema.js'
import {
  createSessionService,
  serializeExpiredSessionCookie,
  serializeSessionCookie
} from '../auth/session.js'
import { createUserRepository } from '../auth/userRepository.js'

async function createHarness() {
  const db = new DatabaseSync(':memory:')
  initializeAuthSchema(db)
  let clock = Date.parse('2026-07-13T00:00:00.000Z')
  let byte = 1
  let session = 0
  const now = () => new Date(clock).toISOString()
  const users = createUserRepository(db, { now, randomUUID: () => 'user-1' })
  const user = await users.createUser({
    username: 'localadmin',
    displayName: '本机管理员',
    password: 'Secure-Local-2026!',
    roleId: 'admin',
    mustChangePassword: false
  })
  const sessions = createSessionService(db, {
    now,
    randomUUID: () => `session-${++session}`,
    randomBytes: (size) => Buffer.alloc(size, byte++)
  })
  return { db, users, user, sessions, advance: (ms) => { clock += ms } }
}

function request({ cookie = '', csrf = '', encrypted = false } = {}) {
  return {
    headers: {
      cookie,
      'x-csrf-token': csrf,
      'user-agent': 'Vitest Browser'
    },
    socket: { encrypted }
  }
}

describe('authentication sessions', () => {
  it('stores only hashes and returns a hardened local cookie', async () => {
    const { db, user, sessions } = await createHarness()
    const created = sessions.create(user, request())
    const row = db.prepare('SELECT * FROM sessions WHERE id = ?').get(created.session.id)

    expect(created.token).not.toBe(row.token_hash)
    expect(created.csrfToken).not.toBe(row.csrf_hash)
    expect(row.token_hash).toMatch(/^[a-f0-9]{64}$/)
    expect(row.csrf_hash).toMatch(/^[a-f0-9]{64}$/)
    expect(created.cookie).toContain('s4j_session=')
    expect(created.cookie).toContain('HttpOnly')
    expect(created.cookie).toContain('SameSite=Strict')
    expect(created.cookie).toContain('Path=/')
    expect(created.cookie).not.toContain('Secure')
    expect(serializeSessionCookie('token', { secure: true })).toContain('Secure')
    expect(serializeExpiredSessionCookie()).toContain('Max-Age=0')
    db.close()
  })

  it('authenticates active sessions and enforces idle and absolute expiry', async () => {
    const { db, user, sessions, advance } = await createHarness()
    const created = sessions.create(user, request())
    const req = request({ cookie: `other=x; s4j_session=${created.token}` })

    expect(sessions.authenticate(req)?.user).toMatchObject({ id: user.id, roleId: 'admin' })
    advance(29 * 60 * 1000)
    expect(sessions.authenticate(req)?.session.id).toBe(created.session.id)
    advance(31 * 60 * 1000)
    expect(sessions.authenticate(req)).toBeNull()

    const second = sessions.create(user, request())
    const secondReq = request({ cookie: `s4j_session=${second.token}` })
    advance(8 * 60 * 60 * 1000 + 1)
    expect(sessions.authenticate(secondReq)).toBeNull()
    db.close()
  })

  it('rewrites last_seen_at at most once a minute', async () => {
    const { db, user, sessions, advance } = await createHarness()
    const created = sessions.create(user, request())
    const req = request({ cookie: `s4j_session=${created.token}` })
    sessions.authenticate(req)
    const first = db.prepare('SELECT last_seen_at FROM sessions WHERE id = ?').get(created.session.id).last_seen_at
    advance(30 * 1000)
    sessions.authenticate(req)
    expect(db.prepare('SELECT last_seen_at FROM sessions WHERE id = ?').get(created.session.id).last_seen_at).toBe(first)
    advance(31 * 1000)
    sessions.authenticate(req)
    expect(db.prepare('SELECT last_seen_at FROM sessions WHERE id = ?').get(created.session.id).last_seen_at).not.toBe(first)
    db.close()
  })

  it('requires the matching CSRF token for state-changing requests', async () => {
    const { db, user, sessions } = await createHarness()
    const created = sessions.create(user, request())
    const auth = sessions.authenticate(request({ cookie: `s4j_session=${created.token}` }))

    expect(sessions.verifyCsrf(request({ csrf: created.csrfToken }), auth)).toBe(true)
    expect(sessions.verifyCsrf(request({ csrf: 'wrong-token' }), auth)).toBe(false)
    expect(sessions.verifyCsrf(request(), auth)).toBe(false)
    db.close()
  })

  it('rejects revoked sessions and sessions belonging to disabled users', async () => {
    const { db, users, user, sessions } = await createHarness()
    const first = sessions.create(user, request())
    const firstReq = request({ cookie: `s4j_session=${first.token}` })
    sessions.revoke(first.session.id)
    expect(sessions.authenticate(firstReq)).toBeNull()

    const second = sessions.create(user, request())
    users.updateUser(user.id, { isActive: false })
    expect(sessions.authenticate(request({ cookie: `s4j_session=${second.token}` }))).toBeNull()
    db.close()
  })
})
