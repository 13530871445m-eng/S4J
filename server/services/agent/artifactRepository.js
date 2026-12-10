import { createHash } from 'node:crypto'
import { AgentError, AGENT_ERROR_CODES } from './errors.js'

const ARTIFACT_KINDS = new Set(['report', 'chart-data', 'table', 'ui-payload'])

function rowToArtifact(row) {
  if (!row) return null
  return {
    id: row.id,
    runId: row.run_id,
    kind: row.kind,
    mimeType: row.mime_type,
    storagePath: row.storage_path,
    sha256: row.sha256,
    size: row.size_bytes,
    metadata: JSON.parse(row.metadata_json || '{}'),
    createdAt: row.created_at,
    expiresAt: row.expires_at
  }
}

/**
 * Artifact 仓库（Phase 4 受控操作）：把 Agent 写操作产出的报告/图表/数据表/UI 载荷持久化，
 * 并通过 /api/agent/artifacts/:id 提供受所有权校验的下载。
 * storage 是统一存储接口：{ save(id, data), read(id) -> data, delete(id) }。
 */
export function createArtifactRepository(db, { storage, randomUUID, now = () => new Date().toISOString() } = {}) {
  if (!db || typeof db.exec !== 'function') throw new TypeError('A SQLite database is required')
  if (!storage || typeof storage.save !== 'function' || typeof storage.read !== 'function') {
    throw new TypeError('storage is required')
  }
  if (typeof randomUUID !== 'function') throw new TypeError('randomUUID is required')

  function create({ runId, kind, mimeType = 'application/octet-stream', data, metadata = {}, expiresAtMs = 0 } = {}) {
    if (!runId) throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'runId 是必需的。', { statusCode: 400 })
    if (!ARTIFACT_KINDS.has(kind)) {
      throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, `未知的制品类型：${kind}`, { statusCode: 400 })
    }
    const id = randomUUID()
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(String(data ?? ''), 'utf8')
    const sha256 = createHash('sha256').update(buffer).digest('hex')
    const ts = now()
    const expiresAt = expiresAtMs ? new Date(expiresAtMs).toISOString() : new Date(Date.parse(ts) + 30 * 24 * 60 * 60 * 1000).toISOString()
    storage.save(id, buffer)
    db.prepare(`
      INSERT INTO agent_artifacts
        (id, run_id, kind, mime_type, storage_path, sha256, size_bytes, metadata_json, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, runId, kind, mimeType, `artifact:${id}`, sha256, buffer.length, JSON.stringify(metadata), ts, expiresAt)
    return rowToArtifact(db.prepare('SELECT * FROM agent_artifacts WHERE id = ?').get(id))
  }

  function get(id) {
    return rowToArtifact(db.prepare('SELECT * FROM agent_artifacts WHERE id = ?').get(id))
  }

  function getOwnedArtifact(id, userId) {
    const row = db.prepare(`
      SELECT a.*, s.user_id FROM agent_artifacts a
        JOIN agent_runs r ON a.run_id = r.id
        JOIN agent_sessions s ON r.session_id = s.id
      WHERE a.id = ?
    `).get(id)
    if (!row) throw new AgentError(AGENT_ERROR_CODES.SESSION_NOT_FOUND, '制品不存在。', { statusCode: 404 })
    if (row.user_id !== userId) throw new AgentError(AGENT_ERROR_CODES.SESSION_FORBIDDEN, '无权访问该制品。', { statusCode: 403 })
    return rowToArtifact(row)
  }

  function download(id) {
    const artifact = get(id)
    if (!artifact) return null
    const data = storage.read(artifact.storagePath)
    return { artifact, data }
  }

  function listByRun(runId) {
    return db.prepare('SELECT * FROM agent_artifacts WHERE run_id = ? ORDER BY created_at').all(runId).map(rowToArtifact)
  }

  return { create, get, getOwnedArtifact, download, listByRun }
}