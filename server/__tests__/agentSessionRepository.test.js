import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { initializeAgentSchema } from '../services/agent/schema.js'
import { createAgentSessionRepository } from '../services/agent/sessionRepository.js'
import { AgentError, AGENT_ERROR_CODES } from '../services/agent/errors.js'

function sequentialUuid() {
  let n = 0
  return () => `uuid-${++n}`
}

function fixedClock() {
  let t = 0
  return () => new Date(t++ * 1000).toISOString()
}

function makeRepo() {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON; CREATE TABLE users (id TEXT PRIMARY KEY);')
  initializeAgentSchema(db)
  const insertUser = db.prepare('INSERT INTO users (id) VALUES (?)')
  insertUser.run('user-1')
  insertUser.run('user-2')
  const repo = createAgentSessionRepository(db, { randomUUID: sequentialUuid(), now: fixedClock() })
  return { db, repo }
}

function catchCode(fn) {
  try { fn(); throw new Error('expected throw') } catch (e) { return e?.code }
}

describe('agent session repository', () => {
  it('creates, lists, and owns sessions', () => {
    const { db, repo } = makeRepo()
    const session = repo.createSession({ userId: 'user-1', title: '事故复盘', activeContext: { accidentId: 28 } })
    expect(session.id).toMatch(/^uuid-/)
    expect(session.userId).toBe('user-1')
    expect(session.status).toBe('active')
    expect(session.activeContext).toEqual({ accidentId: 28 })

    expect(repo.listSessions('user-1')).toHaveLength(1)
    expect(repo.listSessions('user-2')).toHaveLength(0)

    const owned = repo.requireOwnedSession(session.id, 'user-1')
    expect(owned.id).toBe(session.id)
    expect(catchCode(() => repo.requireOwnedSession(session.id, 'user-2'))).toBe(AGENT_ERROR_CODES.SESSION_FORBIDDEN)
    expect(catchCode(() => repo.requireOwnedSession('missing', 'user-1'))).toBe(AGENT_ERROR_CODES.SESSION_NOT_FOUND)
    db.close()
  })

  it('updates sessions (rename and archive)', () => {
    const { db, repo } = makeRepo()
    const session = repo.createSession({ userId: 'user-1', title: '初始' })
    repo.updateSession(session.id, { title: '改名后', status: 'archived', summary: '摘要', activeContext: { a: 1 } })
    const updated = repo.requireOwnedSession(session.id, 'user-1')
    expect(updated.title).toBe('改名后')
    expect(updated.status).toBe('archived')
    expect(updated.summary).toBe('摘要')
    expect(updated.activeContext).toEqual({ a: 1 })
    db.close()
  })

  it('soft-deletes sessions without removing audit metadata', () => {
    const { db, repo } = makeRepo()
    const session = repo.createSession({ userId: 'user-1', title: '待删' })
    repo.appendMessage({ sessionId: session.id, role: 'user', content: { text: '秘密' }, tokenCount: 2 })
    repo.softDeleteSession(session.id)
    const deleted = repo.requireOwnedSession(session.id, 'user-1')
    expect(deleted.status).toBe('deleted')
    expect(deleted.summary).toBe('')
    expect(repo.listSessions('user-1')).toHaveLength(0)
    const messages = repo.listMessages(session.id)
    expect(messages).toHaveLength(1)
    expect(messages[0].content).toEqual({ deleted: true })
    db.close()
  })

  it('appends messages with monotonic sequences and lists them', () => {
    const { db, repo } = makeRepo()
    const session = repo.createSession({ userId: 'user-1', title: 't' })
    const m1 = repo.appendMessage({ sessionId: session.id, role: 'user', content: { text: 'a' }, tokenCount: 1 })
    const m2 = repo.appendMessage({ sessionId: session.id, role: 'assistant', content: { text: 'b' }, tokenCount: 2 })
    expect(m1.sequence).toBe(1)
    expect(m2.sequence).toBe(2)
    expect(repo.listMessages(session.id).map((m) => m.role)).toEqual(['user', 'assistant'])
    db.close()
  })

  it('creates runs, enforces ownership, and updates status', () => {
    const { db, repo } = makeRepo()
    const session = repo.createSession({ userId: 'user-1', title: 't' })
    const message = repo.appendMessage({ sessionId: session.id, role: 'user', content: { text: '分析事故 28' }, tokenCount: 4 })
    const run = repo.createRun({ sessionId: session.id, userMessageId: message.id, providerId: 'mock', modelId: 'mock-1', mode: 'standard' })
    expect(run.status).toBe('received')

    const owned = repo.getOwnedRun(run.id, 'user-1')
    expect(owned.id).toBe(run.id)
    expect(catchCode(() => repo.getOwnedRun(run.id, 'user-2'))).toBe(AGENT_ERROR_CODES.SESSION_FORBIDDEN)
    expect(catchCode(() => repo.getOwnedRun('missing', 'user-1'))).toBe(AGENT_ERROR_CODES.RUN_NOT_FOUND)

    repo.updateRunStatus(run.id, 'completed', { completedAt: '2026-08-03T00:00:00.000Z', usage: { inputTokens: 5 }, trust: { level: 'high' } })
    const updated = repo.getOwnedRun(run.id, 'user-1')
    expect(updated.status).toBe('completed')
    expect(updated.completedAt).toBe('2026-08-03T00:00:00.000Z')
    expect(updated.usage).toEqual({ inputTokens: 5 })
    expect(updated.trust).toEqual({ level: 'high' })
    db.close()
  })

  it('appends events with monotonic sequences and lists after a cursor', () => {
    const { db, repo } = makeRepo()
    const session = repo.createSession({ userId: 'user-1', title: 't' })
    const message = repo.appendMessage({ sessionId: session.id, role: 'user', content: { text: 'x' }, tokenCount: 1 })
    const run = repo.createRun({ sessionId: session.id, userMessageId: message.id, providerId: 'mock', modelId: 'mock-1', mode: 'standard' })
    repo.appendEvent(run.id, 'run_started', { status: 'received' })
    repo.appendEvent(run.id, 'plan_summary', { text: '读取事故并分析' })
    expect(repo.listEventsAfter(run.id, 1).map((event) => event.sequence)).toEqual([2])
    expect(repo.listEventsAfter(run.id, 0).map((event) => event.eventType)).toEqual(['run_started', 'plan_summary'])
    db.close()
  })
})
