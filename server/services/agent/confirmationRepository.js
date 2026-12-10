import { createHash, randomBytes } from 'node:crypto'
import { AgentError, AGENT_ERROR_CODES } from './errors.js'

const DEFAULT_TTL_MS = 5 * 60 * 1000

function hashToken(token) {
  return createHash('sha256').update(String(token)).digest('hex')
}

function rowToConfirmation(row) {
  if (!row) return null
  return {
    id: row.id,
    runId: row.run_id,
    toolCallId: row.tool_call_id,
    userId: row.user_id,
    toolName: row.tool_name,
    inputHash: row.input_hash,
    argumentSummary: row.argument_summary,
    impact: row.impact_text,
    risk: row.risk,
    args: parseJson(row.args_json, {}),
    status: row.status,
    expiresAt: row.expires_at,
    consumedAt: row.consumed_at,
    createdAt: row.created_at
  }
}

function parseJson(value, fallback) {
  if (value == null || value === '') return fallback
  try { return JSON.parse(value) } catch { return fallback }
}

/**
 * 一次性确认与幂等仓库（Phase 4 受控操作）。
 * - 确认 token 绑定 userId / runId / toolName / inputHash，并在数据库事务内原子消费一次。
 * - 重复消费、过期、越权、token 不匹配均返回稳定错误码，写操作不会重复执行。
 */
export function createConfirmationRepository(db, { randomUUID, now = () => new Date().toISOString() } = {}) {
  if (!db || typeof db.exec !== 'function') throw new TypeError('A SQLite database is required')
  if (typeof randomUUID !== 'function') throw new TypeError('randomUUID is required')

  function create({
    runId, toolCallId, userId, toolName, inputHash = '',
    argumentSummary = '', impact = '', risk = 'write', args = {}, expiresAtMs = 0
  } = {}) {
    if (!runId || !toolCallId || !userId || !toolName) {
      throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, '确认缺少必需信息。', { statusCode: 400 })
    }
    const id = randomUUID()
    const token = randomBytes(24).toString('hex')
    const ts = now()
    const expiresAt = new Date(expiresAtMs || Date.now() + DEFAULT_TTL_MS).toISOString()
    db.prepare(`
      INSERT INTO agent_confirmations
        (id, run_id, tool_call_id, user_id, token_hash, tool_name, input_hash,
         argument_summary, impact_text, risk, args_json, status, expires_at, consumed_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL, ?)
    `).run(id, runId, toolCallId, userId, hashToken(token), toolName, inputHash,
      argumentSummary, impact, risk, JSON.stringify(args ?? {}), expiresAt, ts)
    return { ...rowToConfirmation(db.prepare('SELECT * FROM agent_confirmations WHERE id = ?').get(id)), token }
  }

  function get(id) {
    const row = db.prepare('SELECT * FROM agent_confirmations WHERE id = ?').get(id)
    return rowToConfirmation(row)
  }

  function getByCall(runId, toolCallId) {
    const row = db.prepare(
      'SELECT * FROM agent_confirmations WHERE run_id = ? AND tool_call_id = ? ORDER BY created_at DESC LIMIT 1'
    ).get(runId, toolCallId)
    return rowToConfirmation(row)
  }

  function statusOf(id) {
    const row = db.prepare('SELECT status FROM agent_confirmations WHERE id = ?').get(id)
    return row ? row.status : null
  }

  function consume({ id, userId, token, now: ts = now() } = {}) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const row = db.prepare('SELECT * FROM agent_confirmations WHERE id = ?').get(id)
      if (!row) {
        db.exec('ROLLBACK')
        throw new AgentError(AGENT_ERROR_CODES.CONFIRMATION_REPLAYED, '确认不存在或已被消费。', { statusCode: 404 })
      }
      if (row.user_id !== userId) {
        db.exec('ROLLBACK')
        throw new AgentError(AGENT_ERROR_CODES.SESSION_FORBIDDEN, '无权操作该确认。', { statusCode: 403 })
      }
      if (row.status !== 'pending') {
        db.exec('ROLLBACK')
        throw new AgentError(AGENT_ERROR_CODES.CONFIRMATION_REPLAYED, '确认已被消费，不能重复执行。', { statusCode: 409 })
      }
      if (hashToken(token) !== row.token_hash) {
        db.exec('ROLLBACK')
        throw new AgentError(AGENT_ERROR_CODES.CONFIRMATION_REPLAYED, '确认令牌无效。', { statusCode: 409 })
      }
      if (Date.parse(ts) > Date.parse(row.expires_at)) {
        db.prepare("UPDATE agent_confirmations SET status = 'expired' WHERE id = ?").run(id)
        db.exec('COMMIT')
        throw new AgentError(AGENT_ERROR_CODES.CONFIRMATION_EXPIRED, '确认已过期。', { statusCode: 410 })
      }
      db.prepare("UPDATE agent_confirmations SET status = 'consumed', consumed_at = ? WHERE id = ?").run(ts, id)
      db.exec('COMMIT')
      return rowToConfirmation(db.prepare('SELECT * FROM agent_confirmations WHERE id = ?').get(id))
    } catch (error) {
      if (error instanceof AgentError) throw error
      try { db.exec('ROLLBACK') } catch { /* already rolled back */ }
      throw error
    }
  }

  function reject({ id, userId, now: ts = now() } = {}) {
    const row = db.prepare('SELECT * FROM agent_confirmations WHERE id = ?').get(id)
    if (!row) throw new AgentError(AGENT_ERROR_CODES.CONFIRMATION_REPLAYED, '确认不存在。', { statusCode: 404 })
    if (row.user_id !== userId) throw new AgentError(AGENT_ERROR_CODES.SESSION_FORBIDDEN, '无权操作该确认。', { statusCode: 403 })
    if (row.status !== 'pending') throw new AgentError(AGENT_ERROR_CODES.CONFIRMATION_REPLAYED, '确认已被处理。', { statusCode: 409 })
    db.prepare("UPDATE agent_confirmations SET status = 'rejected', consumed_at = ? WHERE id = ?").run(ts, id)
    return rowToConfirmation(db.prepare('SELECT * FROM agent_confirmations WHERE id = ?').get(id))
  }

  function expireStale(nowMs = Date.now()) {
    const result = db.prepare(
      "UPDATE agent_confirmations SET status = 'expired' WHERE status = 'pending' AND expires_at <= ?"
    ).run(new Date(nowMs).toISOString())
    return Number(result.changes) || 0
  }

  return { create, get, getByCall, statusOf, consume, reject, expireStale }
}