import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import { createAuditLogger } from '../auth/audit.js'
import { initializeAuthSchema } from '../auth/schema.js'
import { createSessionService } from '../auth/session.js'
import { createUserRepository } from '../auth/userRepository.js'
import { buildAuthRouter, Router } from '../routes/index.js'

function createResponse() {
  return {
    statusCode: null,
    body: null,
    headers: {},
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = value
    }
  }
}

function request({ payload = {}, auth = null, cookie = '', csrf = '' } = {}) {
  return {
    payload,
    auth,
    headers: {
      cookie,
      'x-csrf-token': csrf,
      'user-agent': 'Vitest Browser'
    },
    socket: { encrypted: false }
  }
}

async function invoke(router, method, pathname, options = {}) {
  const match = router.resolve(method, pathname)
  expect(match).not.toBeNull()
  const req = request(options)
  const res = createResponse()
  await match.handler(req, res, new URL(`http://localhost${pathname}`), match.params)
  return { req, res }
}

async function createHarness() {
  const db = new DatabaseSync(':memory:')
  initializeAuthSchema(db)
  let clock = Date.parse('2026-07-13T00:00:00.000Z')
  let userId = 0
  let sessionId = 0
  let byte = 1
  const now = () => new Date(clock).toISOString()
  const users = createUserRepository(db, {
    now,
    randomUUID: () => `user-${++userId}`
  })
  const sessions = createSessionService(db, {
    now,
    randomUUID: () => `session-${++sessionId}`,
    randomBytes: (size) => Buffer.alloc(size, byte++)
  })
  const audit = createAuditLogger(db, { now })
  const router = buildAuthRouter({
    db,
    users,
    sessions,
    audit,
    now,
    temporaryPassword: () => 'Temporary-Local-2026!',
    sendJson: (res, statusCode, body) => {
      res.statusCode = statusCode
      res.body = body
    },
    readJsonBody: async (req) => req.payload
  })
  return {
    db,
    users,
    sessions,
    audit,
    router,
    advance(ms) { clock += ms }
  }
}

async function createAdmin(harness, overrides = {}) {
  return harness.users.createUser({
    username: 'localadmin',
    displayName: '本机管理员',
    password: 'Secure-Local-2026!',
    roleId: 'admin',
    mustChangePassword: false,
    ...overrides
  })
}

async function login(harness, username = 'localadmin', password = 'Secure-Local-2026!') {
  return invoke(harness.router, 'POST', '/api/auth/login', {
    payload: { username, password }
  })
}

function cookieFrom(response) {
  return String(response.headers['set-cookie'] || '').split(';')[0]
}

describe('authentication API routes', () => {
  it('adds PATCH routing support', () => {
    const router = new Router()
    router.patch('/api/example/:id', () => {})
    expect(router.resolve('PATCH', '/api/example/42')?.params).toEqual({ id: '42' })
  })

  it('uses one invalid-login response and returns 423 while an account is locked', async () => {
    const harness = await createHarness()
    await createAdmin(harness)

    const missing = await login(harness, 'missing-user', 'Wrong-Local-2026!')
    expect(missing.res).toMatchObject({
      statusCode: 401,
      body: { message: '用户名或密码不正确。' }
    })

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const failed = await login(harness, 'localadmin', 'Wrong-Local-2026!')
      expect(failed.res.statusCode).toBe(401)
    }
    const locked = await login(harness)
    expect(locked.res).toMatchObject({ statusCode: 423, body: { message: '账号已临时锁定，请稍后重试。' } })
    expect(harness.db.prepare("SELECT COUNT(*) count FROM audit_logs WHERE action='auth.login' AND outcome='failed'").get().count)
      .toBe(6)
    harness.db.close()
  })

  it('creates a real cookie session, restores /me with a fresh CSRF token, and revokes logout', async () => {
    const harness = await createHarness()
    const admin = await createAdmin(harness)

    const loggedIn = await login(harness)
    expect(loggedIn.res.statusCode).toBe(200)
    expect(loggedIn.res.headers['set-cookie']).toContain('HttpOnly')
    expect(loggedIn.res.body).toMatchObject({
      user: { id: admin.id, username: 'localadmin', roleId: 'admin' },
      permissions: expect.arrayContaining(['users.manage', 'audit.read']),
      csrfToken: expect.any(String),
      expiresAt: '2026-07-13T08:00:00.000Z',
      mustChangePassword: false
    })

    const cookie = cookieFrom(loggedIn.res)
    const auth = harness.sessions.authenticate(request({ cookie }))
    const me = await invoke(harness.router, 'GET', '/api/auth/me', { auth, cookie })
    expect(me.res.statusCode).toBe(200)
    expect(me.res.body.csrfToken).toEqual(expect.any(String))
    expect(me.res.body.csrfToken).not.toBe(loggedIn.res.body.csrfToken)

    const logoutAuth = harness.sessions.authenticate(request({ cookie }))
    const loggedOut = await invoke(harness.router, 'POST', '/api/auth/logout', { auth: logoutAuth, cookie })
    expect(loggedOut.res.statusCode).toBe(200)
    expect(loggedOut.res.headers['set-cookie']).toContain('Max-Age=0')
    expect(harness.sessions.authenticate(request({ cookie }))).toBeNull()
    harness.db.close()
  })

  it('changes a forced password, clears the flag, and revokes the old session', async () => {
    const harness = await createHarness()
    await createAdmin(harness, { mustChangePassword: true })
    const loggedIn = await login(harness)
    const cookie = cookieFrom(loggedIn.res)
    const auth = harness.sessions.authenticate(request({ cookie }))

    const changed = await invoke(harness.router, 'POST', '/api/auth/change-password', {
      auth,
      cookie,
      payload: {
        currentPassword: 'Secure-Local-2026!',
        newPassword: 'Changed-Local-2026!'
      }
    })
    expect(changed.res).toMatchObject({ statusCode: 200, body: { ok: true } })
    expect(changed.res.headers['set-cookie']).toContain('Max-Age=0')
    expect(harness.sessions.authenticate(request({ cookie }))).toBeNull()
    expect(harness.users.findAuthByUsername('localadmin').mustChangePassword).toBe(false)
    expect((await login(harness)).res.statusCode).toBe(401)
    expect((await login(harness, 'localadmin', 'Changed-Local-2026!')).res.statusCode).toBe(200)
    harness.db.close()
  })

  it('allows only administrators to manage users, reset passwords, and revoke sessions', async () => {
    const harness = await createHarness()
    await createAdmin(harness)
    const loggedIn = await login(harness)
    const adminAuth = harness.sessions.authenticate(request({ cookie: cookieFrom(loggedIn.res) }))

    const created = await invoke(harness.router, 'POST', '/api/users', {
      auth: adminAuth,
      payload: {
        username: 'analyst1',
        displayName: '分析人员',
        password: 'Analyst-Local-2026!',
        roleId: 'analyst'
      }
    })
    expect(created.res).toMatchObject({ statusCode: 201, body: { user: { username: 'analyst1', roleId: 'analyst' } } })
    const analystId = created.res.body.user.id

    const duplicate = await invoke(harness.router, 'POST', '/api/users', {
      auth: adminAuth,
      payload: {
        username: 'ANALYST1',
        displayName: '重复账号',
        password: 'Another-Local-2026!',
        roleId: 'viewer'
      }
    })
    expect(duplicate.res.statusCode).toBe(409)

    const updated = await invoke(harness.router, 'PATCH', `/api/users/${analystId}`, {
      auth: adminAuth,
      payload: { roleId: 'reviewer', isActive: false }
    })
    expect(updated.res).toMatchObject({ statusCode: 200, body: { user: { roleId: 'reviewer', isActive: false } } })

    const reset = await invoke(harness.router, 'POST', `/api/users/${analystId}/reset-password`, { auth: adminAuth })
    expect(reset.res).toMatchObject({
      statusCode: 200,
      body: { temporaryPassword: 'Temporary-Local-2026!', user: { mustChangePassword: true } }
    })
    expect(JSON.stringify(harness.db.prepare('SELECT * FROM users WHERE id = ?').get(analystId)))
      .not.toContain('Temporary-Local-2026!')

    const revoked = await invoke(harness.router, 'POST', `/api/users/${analystId}/revoke-sessions`, { auth: adminAuth })
    expect(revoked.res).toMatchObject({ statusCode: 200, body: { ok: true } })

    const analyst = harness.users.findById(analystId)
    const denied = await invoke(harness.router, 'GET', '/api/users', {
      auth: { user: analyst, session: { id: 'analyst-session' } }
    })
    expect(denied.res.statusCode).toBe(403)

    const listed = await invoke(harness.router, 'GET', '/api/users', { auth: adminAuth })
    expect(listed.res.body.items).toHaveLength(2)
    harness.db.close()
  })

  it('returns only redacted audit details to users with audit.read', async () => {
    const harness = await createHarness()
    await createAdmin(harness)
    const loggedIn = await login(harness)
    const adminAuth = harness.sessions.authenticate(request({ cookie: cookieFrom(loggedIn.res) }))
    harness.audit.write({
      userId: adminAuth.user.id,
      username: adminAuth.user.username,
      action: 'model.config.update',
      outcome: 'success',
      details: { apiKey: 'sk-secret', safe: 'value' }
    })

    const listed = await invoke(harness.router, 'GET', '/api/audit-logs', { auth: adminAuth })
    expect(listed.res.statusCode).toBe(200)
    expect(listed.res.body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({
        action: 'model.config.update',
        details: { apiKey: '[REDACTED]', safe: 'value' }
      })
    ]))
    expect(JSON.stringify(listed.res.body)).not.toContain('sk-secret')
    harness.db.close()
  })
})
