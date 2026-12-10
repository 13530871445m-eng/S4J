import { AgentError, AGENT_ERROR_CODES } from './errors.js'

const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000

function parseJson(value, fallback) {
  if (value == null || value === '') return fallback
  try { return JSON.parse(value) } catch { return fallback }
}

function rowToSession(row) {
  if (!row) return null
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    status: row.status,
    activeContext: parseJson(row.active_context_json, {}),
    providerSnapshot: parseJson(row.provider_snapshot_json, {}),
    summary: row.summary_text,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastAccessedAt: row.last_accessed_at,
    expiresAt: row.expires_at,
    deletedAt: row.deleted_at
  }
}

function rowToMessage(row) {
  if (!row) return null
  return {
    id: row.id,
    sessionId: row.session_id,
    sequence: row.sequence,
    role: row.role,
    content: parseJson(row.content_json, {}),
    tokenCount: row.token_count,
    createdAt: row.created_at
  }
}

function rowToRun(row) {
  if (!row) return null
  return {
    id: row.id,
    sessionId: row.session_id,
    userMessageId: row.user_message_id,
    status: row.status,
    mode: row.mode,
    playbookId: row.playbook_id,
    providerId: row.provider_id,
    modelId: row.model_id,
    budget: parseJson(row.budget_json, {}),
    usage: parseJson(row.usage_json, {}),
    trust: parseJson(row.trust_json, {}),
    errorCode: row.error_code,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    cancelledAt: row.cancelled_at
  }
}

function rowToEvent(row) {
  if (!row) return null
  return {
    id: row.id,
    runId: row.run_id,
    sequence: row.sequence,
    eventType: row.event_type,
    payload: parseJson(row.payload_json, {}),
    createdAt: row.created_at
  }
}

export function createAgentSessionRepository(db, { randomUUID, now }) {
  if (!db || typeof db.exec !== 'function') throw new TypeError('A SQLite database is required')
  if (typeof randomUUID !== 'function') throw new TypeError('randomUUID is required')
  if (typeof now !== 'function') throw new TypeError('now is required')

  function nextSequence(table, column, where, params) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const row = db.prepare(`SELECT COALESCE(MAX(${column}), 0) AS max_seq FROM ${table} WHERE ${where}`).get(...params)
      const next = (row?.max_seq || 0) + 1
      db.exec('COMMIT')
      return next
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  function createSession({ userId, title, activeContext = {}, providerSnapshot = {} }) {
    const id = randomUUID()
    const ts = now()
    const expiresAt = new Date(Date.parse(ts) + SESSION_TTL_MS).toISOString()
    db.prepare(`
      INSERT INTO agent_sessions
        (id, user_id, title, status, active_context_json, provider_snapshot_json, summary_text,
         created_at, updated_at, last_accessed_at, expires_at, deleted_at)
      VALUES (?, ?, ?, 'active', ?, ?, '', ?, ?, ?, ?, NULL)
    `).run(id, userId, title, JSON.stringify(activeContext), JSON.stringify(providerSnapshot), ts, ts, ts, expiresAt)
    return requireOwnedSession(id, userId)
  }

  function listSessions(userId) {
    const rows = db.prepare(
      "SELECT * FROM agent_sessions WHERE user_id = ? AND status != 'deleted' ORDER BY updated_at DESC"
    ).all(userId)
    return rows.map(rowToSession)
  }

  function requireOwnedSession(sessionId, userId) {
    const row = db.prepare('SELECT * FROM agent_sessions WHERE id = ?').get(sessionId)
    if (!row) throw new AgentError(AGENT_ERROR_CODES.SESSION_NOT_FOUND, 'Agent 会话不存在。', { statusCode: 404 })
    if (row.user_id !== userId) throw new AgentError(AGENT_ERROR_CODES.SESSION_FORBIDDEN, '无权访问该 Agent 会话。', { statusCode: 403 })
    return rowToSession(row)
  }

  function updateSession(sessionId, { title, status, summary, activeContext, providerSnapshot } = {}) {
    const current = db.prepare('SELECT * FROM agent_sessions WHERE id = ?').get(sessionId)
    if (!current) throw new AgentError(AGENT_ERROR_CODES.SESSION_NOT_FOUND, 'Agent 会话不存在。', { statusCode: 404 })
    const ts = now()
    db.prepare(`
      UPDATE agent_sessions SET
        title = ?, status = ?, summary_text = ?, active_context_json = ?, provider_snapshot_json = ?,
        updated_at = ?, last_accessed_at = ?
      WHERE id = ?
    `).run(
      title ?? current.title,
      status ?? current.status,
      summary ?? current.summary_text,
      activeContext != null ? JSON.stringify(activeContext) : current.active_context_json,
      providerSnapshot != null ? JSON.stringify(providerSnapshot) : current.provider_snapshot_json,
      ts, ts, sessionId
    )
    return requireOwnedSession(sessionId, current.user_id)
  }

  function softDeleteSession(sessionId) {
    const current = db.prepare('SELECT * FROM agent_sessions WHERE id = ?').get(sessionId)
    if (!current) throw new AgentError(AGENT_ERROR_CODES.SESSION_NOT_FOUND, 'Agent 会话不存在。', { statusCode: 404 })
    const ts = now()
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare(`
        UPDATE agent_sessions SET status = 'deleted', summary_text = '', deleted_at = ?, updated_at = ?
        WHERE id = ?
      `).run(ts, ts, sessionId)
      db.prepare("UPDATE agent_messages SET content_json = '{\"deleted\":true}' WHERE session_id = ?").run(sessionId)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  function appendMessage({ sessionId, role, content, tokenCount }) {
    const sequence = nextSequence('agent_messages', 'sequence', 'session_id = ?', [sessionId])
    const id = randomUUID()
    const ts = now()
    db.prepare(`
      INSERT INTO agent_messages (id, session_id, sequence, role, content_json, token_count, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, sessionId, sequence, role, JSON.stringify(content ?? {}), tokenCount, ts)
    return rowToMessage(db.prepare('SELECT * FROM agent_messages WHERE id = ?').get(id))
  }

  function listMessages(sessionId) {
    return db.prepare('SELECT * FROM agent_messages WHERE session_id = ? ORDER BY sequence').all(sessionId).map(rowToMessage)
  }

  function createRun({ sessionId, userMessageId, providerId, modelId, mode, playbookId = null, budget = {} }) {
    const id = randomUUID()
    const ts = now()
    db.prepare(`
      INSERT INTO agent_runs
        (id, session_id, user_message_id, status, mode, playbook_id, provider_id, model_id,
         budget_json, usage_json, trust_json, error_code, started_at, completed_at, cancelled_at)
      VALUES (?, ?, ?, 'received', ?, ?, ?, ?, ?, '{}', '{}', NULL, ?, NULL, NULL)
    `).run(id, sessionId, userMessageId, mode, playbookId, providerId, modelId, JSON.stringify(budget), ts)
    return rowToRun(db.prepare('SELECT * FROM agent_runs WHERE id = ?').get(id))
  }

  function getOwnedRun(runId, userId) {
    const row = db.prepare(`
      SELECT r.*, s.user_id AS session_user_id
      FROM agent_runs r JOIN agent_sessions s ON r.session_id = s.id
      WHERE r.id = ?
    `).get(runId)
    if (!row) throw new AgentError(AGENT_ERROR_CODES.RUN_NOT_FOUND, 'Agent 运行不存在。', { statusCode: 404 })
    if (row.session_user_id !== userId) throw new AgentError(AGENT_ERROR_CODES.SESSION_FORBIDDEN, '无权访问该 Agent 运行。', { statusCode: 403 })
    return rowToRun(row)
  }

  function updateRunStatus(runId, status, { completedAt, cancelledAt, errorCode, usage, trust } = {}) {
    const current = db.prepare('SELECT * FROM agent_runs WHERE id = ?').get(runId)
    if (!current) throw new AgentError(AGENT_ERROR_CODES.RUN_NOT_FOUND, 'Agent 运行不存在。', { statusCode: 404 })
    db.prepare(`
      UPDATE agent_runs SET
        status = ?, completed_at = ?, cancelled_at = ?, error_code = ?,
        usage_json = ?, trust_json = ?
      WHERE id = ?
    `).run(
      status,
      completedAt ?? current.completed_at,
      cancelledAt ?? current.cancelled_at,
      errorCode ?? current.error_code,
      usage != null ? JSON.stringify(usage) : current.usage_json,
      trust != null ? JSON.stringify(trust) : current.trust_json,
      runId
    )
    return rowToRun(db.prepare('SELECT * FROM agent_runs WHERE id = ?').get(runId))
  }

  function appendEvent(runId, eventType, payload) {
    const sequence = nextSequence('agent_run_events', 'sequence', 'run_id = ?', [runId])
    const ts = now()
    db.prepare(`
      INSERT INTO agent_run_events (run_id, sequence, event_type, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(runId, sequence, eventType, JSON.stringify(payload ?? {}), ts)
    return rowToEvent(db.prepare('SELECT * FROM agent_run_events WHERE run_id = ? AND sequence = ?').get(runId, sequence))
  }

  function listEventsAfter(runId, afterSequence) {
    return db.prepare('SELECT * FROM agent_run_events WHERE run_id = ? AND sequence > ? ORDER BY sequence')
      .all(runId, afterSequence)
      .map(rowToEvent)
  }

  return {
    createSession, listSessions, requireOwnedSession, updateSession, softDeleteSession,
    appendMessage, listMessages, createRun, getOwnedRun, updateRunStatus, appendEvent, listEventsAfter
  }
}
