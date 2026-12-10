import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'

import { createAuditLogger } from '../auth/audit.js'
import { initializeAuthSchema } from '../auth/schema.js'
import { createSessionService } from '../auth/session.js'
import { createUserRepository } from '../auth/userRepository.js'
import { createRequestSecurity } from '../middleware/requestSecurity.js'
import { buildAuthRouter, Router } from '../routes/index.js'

const resources = []

afterEach(async () => {
  for (const resource of resources.splice(0)) await resource()
})

function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body)
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload)
  })
  res.end(payload)
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}) } catch (error) { reject(error) }
    })
    req.on('error', reject)
  })
}

async function createHarness() {
  const db = new DatabaseSync(':memory:')
  initializeAuthSchema(db)
  let userId = 0
  let sessionId = 0
  let byte = 1
  const users = createUserRepository(db, { randomUUID: () => `user-${++userId}` })
  const sessions = createSessionService(db, {
    randomUUID: () => `session-${++sessionId}`,
    randomBytes: (size) => Buffer.alloc(size, byte++)
  })
  const audit = createAuditLogger(db)
  const authRouter = buildAuthRouter({ db, users, sessions, audit, sendJson, readJsonBody })
  const appRouter = new Router()
  appRouter.get('/api/health', (_req, res) => sendJson(res, 200, { ok: true }))
  appRouter.get('/api/workbench/overview', (_req, res) => sendJson(res, 200, { ok: true }))
  appRouter.post('/api/workbench/analysis', (_req, res) => sendJson(res, 200, { ok: true }))
  appRouter.post('/api/workbench/report/docx', (_req, res) => sendJson(res, 200, { ok: true }))
  appRouter.post('/api/validation/projects/v-1/annotations', (_req, res) => sendJson(res, 200, { ok: true }))
  appRouter.post('/api/validation/reports/report-1/release', (_req, res) => sendJson(res, 200, { ok: true }))
  const security = createRequestSecurity({ sessionService: sessions, sendJson, audit })

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`)
    try {
      const result = await security.guard(req, res, url.pathname)
      if (!result.allowed) return
      const match = authRouter.resolve(req.method, url.pathname) || appRouter.resolve(req.method, url.pathname)
      if (!match) {
        sendJson(res, 404, { message: '接口不存在。' })
        return
      }
      await match.handler(req, res, url, match.params)
    } catch (error) {
      sendJson(res, 500, { message: error.message })
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  resources.push(() => new Promise((resolve) => server.close(resolve)))
  resources.push(() => db.close())
  const address = server.address()
  return { db, users, baseUrl: `http://127.0.0.1:${address.port}` }
}

async function request(baseUrl, path, { method = 'GET', cookie = '', csrf = '', body } = {}) {
  const headers = {}
  if (cookie) headers.Cookie = cookie
  if (csrf) headers['X-CSRF-Token'] = csrf
  if (body != null) headers['Content-Type'] = 'application/json'
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body == null ? undefined : JSON.stringify(body)
  })
  const payload = await response.json()
  return { response, payload }
}

async function login(baseUrl, username, password) {
  const result = await request(baseUrl, '/api/auth/login', {
    method: 'POST',
    body: { username, password }
  })
  return {
    ...result,
    cookie: String(result.response.headers.get('set-cookie') || '').split(';')[0],
    csrf: result.payload.csrfToken
  }
}

describe('local authentication boundary over real HTTP', () => {
  it('enforces role permissions, CSRF, logout, and immediate disabled-user revocation', async () => {
    const harness = await createHarness()
    const accounts = [
      ['admin1', 'Safe-Root-2026!', 'admin'],
      ['analyst1', 'Safe-Analyze-2026!', 'analyst'],
      ['reviewer1', 'Safe-Review-2026!', 'reviewer'],
      ['viewer1', 'Safe-Read-2026!', 'viewer']
    ]
    const created = {}
    for (const [username, password, roleId] of accounts) {
      created[roleId] = await harness.users.createUser({
        username,
        displayName: username,
        password,
        roleId,
        mustChangePassword: false
      })
    }

    expect((await request(harness.baseUrl, '/api/health')).response.status).toBe(200)
    expect((await request(harness.baseUrl, '/api/workbench/overview')).response.status).toBe(401)

    const viewer = await login(harness.baseUrl, 'viewer1', 'Safe-Read-2026!')
    expect(viewer.response.status).toBe(200)
    expect((await request(harness.baseUrl, '/api/workbench/overview', { cookie: viewer.cookie })).response.status).toBe(200)
    expect((await request(harness.baseUrl, '/api/workbench/analysis', { method: 'POST', cookie: viewer.cookie, csrf: viewer.csrf })).response.status).toBe(403)
    expect((await request(harness.baseUrl, '/api/workbench/report/docx', { method: 'POST', cookie: viewer.cookie, csrf: viewer.csrf })).response.status).toBe(403)

    const analyst = await login(harness.baseUrl, 'analyst1', 'Safe-Analyze-2026!')
    expect((await request(harness.baseUrl, '/api/workbench/analysis', { method: 'POST', cookie: analyst.cookie })).payload.code).toBe('CSRF_INVALID')
    expect((await request(harness.baseUrl, '/api/workbench/analysis', { method: 'POST', cookie: analyst.cookie, csrf: analyst.csrf })).response.status).toBe(200)
    expect((await request(harness.baseUrl, '/api/workbench/report/docx', { method: 'POST', cookie: analyst.cookie, csrf: analyst.csrf })).response.status).toBe(200)
    expect((await request(harness.baseUrl, '/api/users', { cookie: analyst.cookie })).response.status).toBe(403)

    const reviewer = await login(harness.baseUrl, 'reviewer1', 'Safe-Review-2026!')
    expect((await request(harness.baseUrl, '/api/validation/projects/v-1/annotations', { method: 'POST', cookie: reviewer.cookie, csrf: reviewer.csrf })).response.status).toBe(200)
    expect((await request(harness.baseUrl, '/api/validation/reports/report-1/release', { method: 'POST', cookie: reviewer.cookie, csrf: reviewer.csrf })).response.status).toBe(403)

    const admin = await login(harness.baseUrl, 'admin1', 'Safe-Root-2026!')
    expect((await request(harness.baseUrl, '/api/users', { cookie: admin.cookie })).response.status).toBe(200)
    expect((await request(harness.baseUrl, `/api/users/${created.viewer.id}`, {
      method: 'PATCH',
      cookie: admin.cookie,
      csrf: admin.csrf,
      body: { isActive: false }
    })).response.status).toBe(200)
    expect((await request(harness.baseUrl, '/api/workbench/overview', { cookie: viewer.cookie })).response.status).toBe(401)

    expect((await request(harness.baseUrl, '/api/auth/logout', {
      method: 'POST',
      cookie: analyst.cookie,
      csrf: analyst.csrf
    })).response.status).toBe(200)
    expect((await request(harness.baseUrl, '/api/workbench/overview', { cookie: analyst.cookie })).response.status).toBe(401)
  })

  it('reaches password recovery without a session and blocks other APIs until the password changes', async () => {
    const harness = await createHarness()
    const recovery = await request(harness.baseUrl, '/api/auth/recovery/question', {
      method: 'POST',
      body: { username: 'nobody' }
    })
    expect(recovery.response.status).toBe(404)
    expect(recovery.payload.code).not.toBe('AUTH_REQUIRED')

    await harness.users.createUser({
      username: 'fresh1',
      displayName: 'fresh',
      password: 'Safe-Fresh-2026!',
      roleId: 'analyst',
      mustChangePassword: true
    })
    const fresh = await login(harness.baseUrl, 'fresh1', 'Safe-Fresh-2026!')
    expect(fresh.response.status).toBe(200)

    const blocked = await request(harness.baseUrl, '/api/workbench/overview', { cookie: fresh.cookie })
    expect(blocked.response.status).toBe(403)
    expect(blocked.payload.code).toBe('PASSWORD_CHANGE_REQUIRED')
    const profile = await request(harness.baseUrl, '/api/auth/me', { cookie: fresh.cookie })
    expect(profile.response.status).toBe(200)
    expect((await request(harness.baseUrl, '/api/auth/logout', {
      method: 'POST',
      cookie: fresh.cookie,
      csrf: profile.payload.csrfToken
    })).response.status).toBe(200)
  })
})
