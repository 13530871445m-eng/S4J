import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import { initializeAgentSchema } from '../services/agent/schema.js'
import { createAgentSessionRepository } from '../services/agent/sessionRepository.js'
import { createProviderProfileRepository } from '../services/agent/providerProfileRepository.js'
import { createSecretStore } from '../security/secretStore.js'
import { Router } from '../routes/index.js'
import registerAgent from '../routes/agent.js'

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

function request({ payload = {}, auth = null } = {}) {
  return {
    payload,
    auth,
    headers: {},
    socket: { encrypted: false }
  }
}

async function invoke(router, method, pathname, options = {}) {
  const match = router.resolve(method, pathname)
  if (!match) return null
  const req = request(options)
  const res = createResponse()
  await match.handler(req, res, new URL(`http://localhost${pathname}`), match.params)
  return { req, res, params: match.params }
}

function createHarness({ masterKey = '0123456789abcdef0123456789abcdef' } = {}) {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON; CREATE TABLE users (id TEXT PRIMARY KEY);')
  initializeAgentSchema(db)
  db.prepare('INSERT INTO users (id) VALUES (?)').run('user-1')
  db.prepare('INSERT INTO users (id) VALUES (?)').run('user-2')

  let clock = Date.parse('2026-08-03T00:00:00.000Z')
  let uuid = 0
  const now = () => new Date(clock).toISOString()
  const randomUUID = () => `uuid-${++uuid}`

  const secretStore = createSecretStore({ db, masterKey, env: { TEST_KEY: 'env-secret' }, now })
  const sessionRepo = createAgentSessionRepository(db, { randomUUID, now })
  const providerRepo = createProviderProfileRepository(db, { secretStore, now, randomUUID })

  const router = new Router()
  const ctx = {
    db,
    agent: { sessionRepo, providerRepo, secretStore },
    sendJson: (res, statusCode, body) => {
      res.statusCode = statusCode
      res.body = body
    },
    sendNoContent: (res) => {
      res.statusCode = 204
      res.body = null
    },
    readJsonBody: async (req) => req.payload
  }
  registerAgent(router, ctx)

  return {
    db,
    sessionRepo,
    providerRepo,
    secretStore,
    router,
    ctx,
    advance(ms) { clock += ms }
  }
}

function authFor(userId, permissions = ['agent.use', 'workbench.read', 'model.manage']) {
  return {
    user: { id: userId, username: `user-${userId}`, permissions, role: 'analyst' },
    session: { id: 'sess-1' }
  }
}

describe('agent session routes', () => {
  it('creates, lists, updates, and deletes sessions for the authenticated user', async () => {
    const h = createHarness()
    const created = await invoke(h.router, 'POST', '/api/agent/sessions', {
      payload: { title: '事故复盘 28', activeContext: { accidentId: 28 } },
      auth: authFor('user-1')
    })
    expect(created.res.statusCode).toBe(201)
    expect(created.res.body).toMatchObject({
      title: '事故复盘 28',
      status: 'active',
      activeContext: { accidentId: 28 },
      userId: 'user-1'
    })
    const sessionId = created.res.body.id

    const list = await invoke(h.router, 'GET', '/api/agent/sessions', { auth: authFor('user-1') })
    expect(list.res.statusCode).toBe(200)
    expect(list.res.body.items).toHaveLength(1)
    expect(list.res.body.items[0].id).toBe(sessionId)

    const updated = await invoke(h.router, 'PATCH', `/api/agent/sessions/${sessionId}`, {
      payload: { title: '事故复盘 28 (v2)', status: 'archived' },
      auth: authFor('user-1')
    })
    expect(updated.res.statusCode).toBe(200)
    expect(updated.res.body).toMatchObject({ title: '事故复盘 28 (v2)', status: 'archived' })

    const deleted = await invoke(h.router, 'DELETE', `/api/agent/sessions/${sessionId}`, { auth: authFor('user-1') })
    expect(deleted.res.statusCode).toBe(204)
    const afterList = await invoke(h.router, 'GET', '/api/agent/sessions', { auth: authFor('user-1') })
    expect(afterList.res.body.items).toHaveLength(0)
  })

  it('rejects cross-user session access with a stable forbidden error', async () => {
    const h = createHarness()
    const created = await invoke(h.router, 'POST', '/api/agent/sessions', {
      payload: { title: '私有会话' },
      auth: authFor('user-1')
    })
    const sessionId = created.res.body.id

    const messages = await invoke(h.router, 'GET', `/api/agent/sessions/${sessionId}/messages`, { auth: authFor('user-2') })
    expect(messages.res.statusCode).toBe(403)
    expect(messages.res.body).toMatchObject({ code: 'AGENT_SESSION_FORBIDDEN' })

    const patched = await invoke(h.router, 'PATCH', `/api/agent/sessions/${sessionId}`, {
      payload: { title: '篡改' },
      auth: authFor('user-2')
    })
    expect(patched.res.statusCode).toBe(403)
  })

  it('returns 404 with a stable code for missing sessions', async () => {
    const h = createHarness()
    const missing = await invoke(h.router, 'GET', '/api/agent/sessions/ghost/messages', { auth: authFor('user-1') })
    expect(missing.res.statusCode).toBe(404)
    expect(missing.res.body).toMatchObject({ code: 'AGENT_SESSION_NOT_FOUND' })
  })

  it('does not accept a user id from the request body', async () => {
    const h = createHarness()
    const created = await invoke(h.router, 'POST', '/api/agent/sessions', {
      payload: { title: '尝试越权', userId: 'user-2' },
      auth: authFor('user-1')
    })
    expect(created.res.body.userId).toBe('user-1')
    const crossList = await invoke(h.router, 'GET', '/api/agent/sessions', { auth: authFor('user-2') })
    expect(crossList.res.body.items).toHaveLength(0)
  })

  it('returns an empty message list for a new session', async () => {
    const h = createHarness()
    const created = await invoke(h.router, 'POST', '/api/agent/sessions', {
      payload: { title: '空会话' },
      auth: authFor('user-1')
    })
    const messages = await invoke(h.router, 'GET', `/api/agent/sessions/${created.res.body.id}/messages`, { auth: authFor('user-1') })
    expect(messages.res.statusCode).toBe(200)
    expect(messages.res.body.items).toEqual([])
  })
})

describe('agent provider profile routes', () => {
  it('creates a profile from an apiKey and never echoes the secret in any response', async () => {
    const h = createHarness()
    const created = await invoke(h.router, 'POST', '/api/ai/providers', {
      payload: {
        name: '生产 OpenAI',
        providerType: 'openai-responses',
        baseUrl: 'https://api.openai.com',
        model: 'gpt-4o',
        apiKey: 'sk-test-123456',
        isPrimary: true
      },
      auth: authFor('user-1')
    })
    expect(created.res.statusCode).toBe(201)
    const profile = created.res.body
    expect(profile.name).toBe('生产 OpenAI')
    expect(profile.providerType).toBe('openai-responses')
    expect(profile.isPrimary).toBe(true)
    expect(profile.hasSecret).toBe(true)
    expect(profile.secretRefScheme).toBe('encrypted-db')
    expect('secretRef' in profile).toBe(false)
    expect('apiKey' in profile).toBe(false)
    expect(JSON.stringify(profile)).not.toContain('sk-test-123456')

    const list = await invoke(h.router, 'GET', '/api/ai/providers', { auth: authFor('user-1') })
    expect(list.res.statusCode).toBe(200)
    expect(list.res.body.items).toHaveLength(1)
    expect(list.res.body.items[0].hasSecret).toBe(true)
    expect('secretRef' in list.res.body.items[0]).toBe(false)
    expect(JSON.stringify(list.res.body)).not.toContain('sk-test-123456')
  })

  it('creates a profile from an env secretRef without storing a new secret', async () => {
    const h = createHarness()
    const created = await invoke(h.router, 'POST', '/api/ai/providers', {
      payload: {
        name: '环境变量 Provider',
        providerType: 'ollama',
        baseUrl: 'http://localhost:11434',
        model: 'llama3',
        secretRef: 'env:TEST_KEY',
        isPrimary: true
      },
      auth: authFor('user-1')
    })
    expect(created.res.statusCode).toBe(201)
    expect(created.res.body.secretRefScheme).toBe('env')
    expect(created.res.body.hasSecret).toBe(true)
  })

  it('updates a profile and clears primary flag on the others', async () => {
    const h = createHarness()
    const first = await invoke(h.router, 'POST', '/api/ai/providers', {
      payload: { name: 'first', providerType: 'mock', baseUrl: '', model: 'mock-1', apiKey: 'k1', isPrimary: true },
      auth: authFor('user-1')
    })
    const second = await invoke(h.router, 'POST', '/api/ai/providers', {
      payload: { name: 'second', providerType: 'mock', baseUrl: '', model: 'mock-2', apiKey: 'k2', isPrimary: false },
      auth: authFor('user-1')
    })
    expect(first.res.body.isPrimary).toBe(true)
    expect(second.res.body.isPrimary).toBe(false)

    const promoted = await invoke(h.router, 'PATCH', `/api/ai/providers/${second.res.body.id}`, {
      payload: { isPrimary: true },
      auth: authFor('user-1')
    })
    expect(promoted.res.statusCode).toBe(200)
    expect(promoted.res.body.isPrimary).toBe(true)

    const list = await invoke(h.router, 'GET', '/api/ai/providers', { auth: authFor('user-1') })
    const primaries = list.res.body.items.filter((p) => p.isPrimary)
    expect(primaries).toHaveLength(1)
    expect(primaries[0].id).toBe(second.res.body.id)
  })

  it('deletes a profile', async () => {
    const h = createHarness()
    const created = await invoke(h.router, 'POST', '/api/ai/providers', {
      payload: { name: 'temp', providerType: 'mock', baseUrl: '', model: 'mock-1', apiKey: 'k1' },
      auth: authFor('user-1')
    })
    const deleted = await invoke(h.router, 'DELETE', `/api/ai/providers/${created.res.body.id}`, { auth: authFor('user-1') })
    expect(deleted.res.statusCode).toBe(204)
    const list = await invoke(h.router, 'GET', '/api/ai/providers', { auth: authFor('user-1') })
    expect(list.res.body.items).toHaveLength(0)
  })

  it('rejects unsupported provider types with a stable error', async () => {
    const h = createHarness()
    const created = await invoke(h.router, 'POST', '/api/ai/providers', {
      payload: { name: 'bad', providerType: 'unsupported', baseUrl: '', model: 'x', apiKey: 'k' },
      auth: authFor('user-1')
    })
    expect(created.res.statusCode).toBe(400)
    expect(created.res.body).toMatchObject({ code: 'AGENT_TOOL_INPUT_INVALID' })
  })

  it('returns a deterministic test summary without leaking the secret', async () => {
    const h = createHarness()
    const created = await invoke(h.router, 'POST', '/api/ai/providers', {
      payload: { name: 'mock', providerType: 'mock', baseUrl: '', model: 'mock-1', apiKey: 'k1', isPrimary: true },
      auth: authFor('user-1')
    })
    const tested = await invoke(h.router, 'POST', `/api/ai/providers/${created.res.body.id}/test`, { auth: authFor('user-1') })
    expect(tested.res.statusCode).toBe(200)
    expect(tested.res.body).toMatchObject({ providerType: 'mock', model: 'mock-1' })
    expect(tested.res.body).toHaveProperty('reachable')
    expect(tested.res.body).toHaveProperty('capabilities')
    expect(tested.res.body.capabilities.nativeToolCalling).toBe(true)
    expect('secretRef' in tested.res.body).toBe(false)
    expect(JSON.stringify(tested.res.body)).not.toContain('k1')
  })
})
