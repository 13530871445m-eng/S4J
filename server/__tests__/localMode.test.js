import { describe, expect, it, vi } from 'vitest'

import { loadServerConfig } from '../app/config.js'
import { ensureLocalModeAdmin, LOCAL_MODE_USERNAME } from '../auth/localMode.js'
import { createRequestSecurity } from '../middleware/requestSecurity.js'

describe('local mode', () => {
  it('forces the listen host to loopback even when a public host is requested', () => {
    expect(loadServerConfig({ S4J_LOCAL_MODE: 'true', S4J_HOST: '0.0.0.0' }).host).toBe('127.0.0.1')
    expect(loadServerConfig({ S4J_LOCAL_MODE: 'true' }).localMode).toBe(true)
    expect(loadServerConfig({}).host).toBe('127.0.0.1')
    expect(loadServerConfig({ S4J_HOST: '0.0.0.0' }).host).toBe('0.0.0.0')
  })

  it('creates a local admin that can open the workbench without a password change', async () => {
    const users = {
      findAuthByUsername: vi.fn(() => null),
      createUser: vi.fn(async (input) => {
        expect(input.username).toBe(LOCAL_MODE_USERNAME)
        expect(input.roleId).toBe('admin')
        expect(input.mustChangePassword).toBe(false)
        expect(input.password.length).toBeGreaterThanOrEqual(10)
        expect(input.password.toLowerCase()).not.toContain(LOCAL_MODE_USERNAME)
        return { id: 'user-local', username: LOCAL_MODE_USERNAME, permissions: ['workbench.read'], mustChangePassword: false }
      }),
      findById: vi.fn()
    }
    const user = await ensureLocalModeAdmin({ users, db: { prepare: () => { throw new Error('db unused') } } })
    expect(user.id).toBe('user-local')
    expect(users.findById).not.toHaveBeenCalled()
  })

  it('clears a forced password change on the reserved local admin', async () => {
    const updates = []
    const users = {
      findAuthByUsername: vi.fn(() => ({
        id: 'user-local',
        username: LOCAL_MODE_USERNAME,
        roleId: 'admin',
        isActive: true,
        mustChangePassword: true
      })),
      updateUser: vi.fn(),
      findById: vi.fn(() => ({
        id: 'user-local',
        username: LOCAL_MODE_USERNAME,
        permissions: ['workbench.read'],
        mustChangePassword: false
      }))
    }
    const db = {
      prepare: (sql) => ({
        run: (...args) => updates.push({ sql, args })
      })
    }
    const user = await ensureLocalModeAdmin({ users, db, now: () => '2026-12-11T00:00:00.000Z' })
    expect(user.mustChangePassword).toBe(false)
    expect(updates[0].sql).toContain('must_change_password = 0')
    expect(updates[0].args).toEqual(['2026-12-11T00:00:00.000Z', '2026-12-11T00:00:00.000Z', 'user-local'])
  })

  it('signs an anonymous local request in as the reserved admin and reuses that session', async () => {
    const user = {
      id: 'user-local',
      username: LOCAL_MODE_USERNAME,
      permissions: ['workbench.read'],
      mustChangePassword: false
    }
    const localMode = { user, token: '', cookie: '' }
    let created = 0
    const sessionService = {
      create() {
        created += 1
        return {
          token: 'tok-1',
          cookie: 's4j_session=tok-1; Path=/; HttpOnly',
          session: { id: 'sess-1', expiresAt: '2099-01-01T00:00:00.000Z' }
        }
      },
      authenticate(req) {
        return String(req.headers?.cookie || '').includes('s4j_session=tok-1')
          ? { user, session: { id: 'sess-1', expiresAt: '2099-01-01T00:00:00.000Z' } }
          : null
      },
      verifyCsrf() { return true }
    }
    const responses = []
    const headers = []
    const sendJson = (_res, statusCode, body) => responses.push({ statusCode, body })
    const guard = createRequestSecurity({
      sessionService,
      sendJson,
      audit: { write() {} },
      localMode
    })
    const res = { setHeader: (name, value) => headers.push([name, value]) }
    const first = await guard.guard({ method: 'GET', headers: {} }, res, '/api/workbench/overview')
    const second = await guard.guard({ method: 'GET', headers: {} }, res, '/api/auth/me')
    expect(first.allowed).toBe(true)
    expect(first.auth.user.username).toBe(LOCAL_MODE_USERNAME)
    expect(second.allowed).toBe(true)
    expect(created).toBe(1)
    expect(headers[0]).toEqual(['Set-Cookie', 's4j_session=tok-1; Path=/; HttpOnly'])
    expect(responses).toEqual([])
  })

  it('still requires a login when local mode is off', async () => {
    const responses = []
    const guard = createRequestSecurity({
      sessionService: { authenticate: () => null, verifyCsrf: () => false },
      sendJson: (_res, statusCode, body) => responses.push({ statusCode, body }),
      audit: { write() {} }
    })
    const result = await guard.guard({ method: 'GET', headers: {} }, {}, '/api/workbench/overview')
    expect(result.allowed).toBe(false)
    expect(responses[0].statusCode).toBe(401)
  })
})
