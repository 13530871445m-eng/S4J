import { DatabaseSync } from 'node:sqlite'
import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'

import { initializeAgentSchema } from '../services/agent/schema.js'
import { createAgentSessionRepository } from '../services/agent/sessionRepository.js'
import { createRunEventBus } from '../services/agent/runEventBus.js'
import { createRunCoordinator } from '../services/agent/runCoordinator.js'
import { Router } from '../routes/index.js'
import registerAgent from '../routes/agent.js'

function createJsonRes() {
  return {
    statusCode: null,
    body: null,
    headers: {},
    ended: false,
    setHeader(name, value) { this.headers[String(name).toLowerCase()] = value },
    writeHead(statusCode, headers) {
      this.statusCode = statusCode
      if (headers) for (const [k, v] of Object.entries(headers)) this.headers[String(k).toLowerCase()] = v
    },
    write() { return true },
    end() { this.ended = true }
  }
}

function createSSERes() {
  const chunks = []
  return {
    statusCode: null,
    body: null,
    headers: {},
    ended: false,
    setHeader(name, value) { this.headers[String(name).toLowerCase()] = value },
    writeHead(statusCode, headers) {
      this.statusCode = statusCode
      if (headers) for (const [k, v] of Object.entries(headers)) this.headers[String(k).toLowerCase()] = v
    },
    write(chunk) {
      chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'))
      return true
    },
    end(chunk) {
      if (chunk) chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'))
      this.ended = true
    },
    flushHeaders() {},
    get sseBody() { return chunks.join('') }
  }
}

function createJsonReq({ payload = null, auth = null } = {}) {
  return { payload, auth, headers: {}, socket: { encrypted: false } }
}

function createSSEReq({ auth = null, lastEventId = null } = {}) {
  const req = new EventEmitter()
  req.auth = auth
  req.headers = {}
  if (lastEventId != null) req.headers['last-event-id'] = String(lastEventId)
  req.socket = { encrypted: false }
  return req
}

function authFor(userId, permissions = ['agent.use', 'workbench.read', 'analysis.run']) {
  return {
    user: { id: userId, username: `user-${userId}`, permissions, role: 'analyst' },
    session: { id: 'sess-1' }
  }
}

function parseSSE(body) {
  const events = []
  for (const block of body.split('\n\n')) {
    if (!block.trim() || block.startsWith(':')) continue
    const event = { id: null, event: null, data: null }
    for (const line of block.split('\n')) {
      if (line.startsWith('id: ')) event.id = Number.parseInt(line.slice(4), 10)
      else if (line.startsWith('event: ')) event.event = line.slice(7)
      else if (line.startsWith('data: ')) {
        try { event.data = JSON.parse(line.slice(6)) } catch { event.data = line.slice(6) }
      }
    }
    events.push(event)
  }
  return events
}

function createMockOrchestrator({ repository, block = null, delay = 0 }) {
  return {
    run: vi.fn(async ({ runId, user, signal }) => {
      repository.updateRunStatus(runId, 'routing', {})
      repository.appendEvent(runId, 'run_started', { runId, userId: user?.id })
      repository.updateRunStatus(runId, 'planning', {})
      repository.appendEvent(runId, 'plan_started', { playbookId: 'accident_review', nodeCount: 3 })
      repository.updateRunStatus(runId, 'executing', {})
      repository.appendEvent(runId, 'tool_started', { callId: 'c1', toolName: 'accident_get', nodeId: 'load' })

      if (block) { try { await block } catch { /* aborted block */ } }
      if (delay > 0) await new Promise((r) => setTimeout(r, delay))

      if (signal?.aborted) {
        repository.updateRunStatus(runId, 'cancelled', { cancelledAt: new Date().toISOString() })
        repository.appendEvent(runId, 'run_cancelled', { reason: 'aborted' })
        return { status: 'cancelled', envelope: null, trust: null, error: null, toolCallCount: 0, corrections: 0 }
      }

      repository.appendEvent(runId, 'tool_completed', { callId: 'c1', toolName: 'accident_get', nodeId: 'load', status: 'success' })
      repository.updateRunStatus(runId, 'verifying', {})
      repository.updateRunStatus(runId, 'completed', { completedAt: new Date().toISOString(), trust: { level: 'medium' } })
      repository.appendEvent(runId, 'run_completed', { status: 'completed', trust: { level: 'medium' } })

      return {
        status: 'completed',
        envelope: { answer: '事故复盘完成', claims: [], limitations: [], advisory: false },
        trust: { level: 'medium', evidenceCoverage: 1, dataCompleteness: 1, toolReliability: 1, modelReleaseStatus: 'qualified' },
        error: null,
        toolCallCount: 1,
        corrections: 0
      }
    })
  }
}

function createHarness({ orchestrator: customOrch = null, block = null, delay = 0 } = {}) {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON; CREATE TABLE users (id TEXT PRIMARY KEY);')
  initializeAgentSchema(db)
  db.prepare('INSERT INTO users (id) VALUES (?)').run('user-1')
  db.prepare('INSERT INTO users (id) VALUES (?)').run('user-2')

  let uuid = 0
  const randomUUID = () => `uuid-${++uuid}`
  const now = () => new Date().toISOString()

  const sessionRepo = createAgentSessionRepository(db, { randomUUID, now })
  const eventBus = createRunEventBus({ repository: sessionRepo })
  const orchestrator = customOrch || createMockOrchestrator({ repository: eventBus, block, delay })
  const coordinator = createRunCoordinator({ orchestrator, repository: sessionRepo, eventBus, now })

  const router = new Router()
  const ctx = {
    db,
    agent: { sessionRepo, coordinator, eventBus },
    sendJson: (res, statusCode, body) => {
      res.statusCode = statusCode
      res.body = body
    },
    sendNoContent: (res) => { res.statusCode = 204; res.body = null },
    readJsonBody: async (req) => req.payload || {}
  }
  registerAgent(router, ctx)

  return { db, sessionRepo, eventBus, coordinator, orchestrator, router, ctx }
}

async function invokeJson(router, method, pathname, options = {}) {
  const match = router.resolve(method, pathname)
  if (!match) return null
  const req = createJsonReq(options)
  const res = createJsonRes()
  await match.handler(req, res, new URL(`http://localhost${pathname}`), match.params)
  return { req, res, params: match.params }
}

async function invokeSSE(router, pathname, { auth, lastEventId } = {}) {
  const match = router.resolve('GET', pathname)
  if (!match) return null
  const req = createSSEReq({ auth, lastEventId })
  const res = createSSERes()
  await match.handler(req, res, new URL(`http://localhost${pathname}`), match.params)
  return { req, res, params: match.params }
}

async function createSession(h, userId = 'user-1') {
  const result = await invokeJson(h.router, 'POST', '/api/agent/sessions', {
    payload: { title: '测试会话', activeContext: { accidentId: 28 } },
    auth: authFor(userId)
  })
  return result.res.body.id
}

async function postMessage(h, sessionId, body = {}, userId = 'user-1') {
  return invokeJson(h.router, 'POST', `/api/agent/sessions/${sessionId}/messages`, {
    payload: { text: '复盘事故28', accidentId: 28, ...body },
    auth: authFor(userId)
  })
}

describe('agent run routes', () => {
  it('POST /api/agent/sessions/:id/messages returns 202 with eventsUrl', async () => {
    const h = createHarness()
    const sessionId = await createSession(h)

    const result = await postMessage(h, sessionId)
    expect(result.res.statusCode).toBe(202)
    expect(result.res.body).toMatchObject({
      runId: expect.any(String),
      messageId: expect.any(String),
      eventsUrl: expect.stringMatching(/\/api\/agent\/runs\/.+\/events$/)
    })

    await h.coordinator.waitFor(result.res.body.runId)
  })

  it('GET /api/agent/runs/:id/events replays events in order after completion', async () => {
    const h = createHarness()
    const sessionId = await createSession(h)

    const post = await postMessage(h, sessionId)
    const runId = post.res.body.runId
    await h.coordinator.waitFor(runId)

    const result = await invokeSSE(h.router, `/api/agent/runs/${runId}/events`, { auth: authFor('user-1') })
    expect(result.res.statusCode).toBe(200)
    expect(result.res.headers['content-type']).toContain('text/event-stream')
    expect(result.res.headers['cache-control']).toBe('no-cache')
    expect(result.res.headers['connection']).toBe('keep-alive')
    expect(result.res.ended).toBe(true)

    const events = parseSSE(result.res.sseBody)
    const eventTypes = events.map((e) => e.event)
    expect(eventTypes).toContain('run_started')
    expect(eventTypes).toContain('plan_started')
    expect(eventTypes).toContain('tool_started')
    expect(eventTypes).toContain('tool_completed')
    expect(eventTypes).toContain('run_completed')

    // Verify sequence ordering
    const ids = events.map((e) => e.id)
    for (let i = 1; i < ids.length; i++) {
      expect(ids[i]).toBeGreaterThan(ids[i - 1])
    }
  })

  it('GET /api/agent/runs/:id/events respects Last-Event-ID for replay', async () => {
    const h = createHarness()
    const sessionId = await createSession(h)

    const post = await postMessage(h, sessionId)
    const runId = post.res.body.runId
    await h.coordinator.waitFor(runId)

    // First, get all events and find the sequence of plan_started
    const full = await invokeSSE(h.router, `/api/agent/runs/${runId}/events`, { auth: authFor('user-1') })
    const fullEvents = parseSSE(full.res.sseBody)
    const planStartedSeq = fullEvents.find((e) => e.event === 'plan_started').id

    // Now request with Last-Event-ID = planStartedSeq, should only get events after that
    const partial = await invokeSSE(h.router, `/api/agent/runs/${runId}/events`, {
      auth: authFor('user-1'),
      lastEventId: planStartedSeq
    })
    const partialEvents = parseSSE(partial.res.sseBody)
    expect(partialEvents.length).toBeGreaterThan(0)
    for (const e of partialEvents) {
      expect(e.id).toBeGreaterThan(planStartedSeq)
    }
    expect(partialEvents.some((e) => e.event === 'run_completed')).toBe(true)
    // plan_started should NOT be in the partial replay
    expect(partialEvents.some((e) => e.event === 'plan_started')).toBe(false)
  })

  it('POST /api/agent/runs/:id/cancel aborts a running run', async () => {
    let resolveBlock
    const block = new Promise((resolve) => { resolveBlock = resolve })
    const h = createHarness({ block })
    const sessionId = await createSession(h)

    const post = await postMessage(h, sessionId)
    const runId = post.res.body.runId

    // Wait for orchestrator to start (it blocks after emitting tool_started)
    await new Promise((r) => setTimeout(r, 50))
    expect(h.coordinator.isRunning(runId)).toBe(true)

    const cancelResult = await invokeJson(h.router, 'POST', `/api/agent/runs/${runId}/cancel`, {
      auth: authFor('user-1')
    })
    expect([200, 202]).toContain(cancelResult.res.statusCode)
    expect(cancelResult.res.body.cancelled).toBe(true)

    // Release the block so the orchestrator can observe the abort
    resolveBlock()
    const result = await h.coordinator.waitFor(runId)
    expect(result.status).toBe('cancelled')

    const run = h.sessionRepo.getOwnedRun(runId, 'user-1')
    expect(run.status).toBe('cancelled')
  })

  it('POST /api/agent/runs/:id/cancel returns 403 for non-owned runs', async () => {
    const h = createHarness()
    const sessionId = await createSession(h, 'user-1')

    const post = await postMessage(h, sessionId, {}, 'user-1')
    const runId = post.res.body.runId
    await h.coordinator.waitFor(runId)

    const cancelResult = await invokeJson(h.router, 'POST', `/api/agent/runs/${runId}/cancel`, {
      auth: authFor('user-2')
    })
    expect(cancelResult.res.statusCode).toBe(403)
    expect(cancelResult.res.body.code).toBe('AGENT_SESSION_FORBIDDEN')
  })

  it('GET /api/agent/runs/:id/events returns 403 for non-owned runs', async () => {
    const h = createHarness()
    const sessionId = await createSession(h, 'user-1')

    const post = await postMessage(h, sessionId, {}, 'user-1')
    const runId = post.res.body.runId
    await h.coordinator.waitFor(runId)

    const result = await invokeSSE(h.router, `/api/agent/runs/${runId}/events`, { auth: authFor('user-2') })
    expect(result.res.statusCode).toBe(403)
  })

  it('SSE disconnect does not cancel the run', async () => {
    let resolveBlock
    const block = new Promise((resolve) => { resolveBlock = resolve })
    const h = createHarness({ block })
    const sessionId = await createSession(h)

    const post = await postMessage(h, sessionId)
    const runId = post.res.body.runId
    await new Promise((r) => setTimeout(r, 50))

    // Start SSE — don't await (handler stays open waiting for live events)
    const match = h.router.resolve('GET', `/api/agent/runs/${runId}/events`)
    const req = createSSEReq({ auth: authFor('user-1') })
    const res = createSSERes()
    const handlerPromise = match.handler(req, res, new URL(`http://localhost/api/agent/runs/${runId}/events`), match.params)

    // Simulate client disconnect
    req.emit('close')
    await new Promise((r) => setTimeout(r, 20))

    // Run should still be active
    expect(h.coordinator.isRunning(runId)).toBe(true)

    // Let the run complete
    resolveBlock()
    const result = await h.coordinator.waitFor(runId)
    expect(result.status).toBe('completed')

    // Resolve the SSE handler promise (it should have cleaned up without errors)
    await handlerPromise
  })

  it('returns 404 for a non-existent run', async () => {
    const h = createHarness()
    const cancelResult = await invokeJson(h.router, 'POST', '/api/agent/runs/ghost/cancel', {
      auth: authFor('user-1')
    })
    expect(cancelResult.res.statusCode).toBe(404)
    expect(cancelResult.res.body.code).toBe('AGENT_RUN_NOT_FOUND')
  })

  it('returns 401 without authentication', async () => {
    const h = createHarness()
    const sessionId = await createSession(h)

    const result = await invokeJson(h.router, 'POST', `/api/agent/sessions/${sessionId}/messages`, {
      payload: { text: '未认证' }
    })
    expect(result.res.statusCode).toBe(401)
  })
})
