import { validateTelemetrySnapshot } from './telemetry/contract.js'

const DEFAULT_LIMIT = 200
const MAX_LIMIT = 1000

export function initializeTelemetrySchema(db) {
  if (!db || typeof db.exec !== 'function') throw new TypeError('A SQLite database is required')
  db.exec(`
    CREATE TABLE IF NOT EXISTS telemetry_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_id TEXT NOT NULL,
      source_type TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      quality TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_telemetry_samples_provider_time
      ON telemetry_samples (provider_id, timestamp ASC, id ASC);

    CREATE TABLE IF NOT EXISTS warning_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_key TEXT NOT NULL UNIQUE,
      provider_id TEXT NOT NULL,
      rule_id TEXT NOT NULL,
      signal_ids_json TEXT NOT NULL DEFAULT '[]',
      severity TEXT NOT NULL,
      state TEXT NOT NULL,
      source_type TEXT NOT NULL DEFAULT '',
      quality TEXT NOT NULL DEFAULT '',
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL,
      recovered_at TEXT,
      acknowledged_at TEXT,
      acknowledged_by TEXT,
      acknowledgement_note TEXT,
      snapshot_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_warning_events_provider_state
      ON warning_events (provider_id, state, last_seen_at DESC);
    CREATE INDEX IF NOT EXISTS idx_warning_events_updated
      ON warning_events (updated_at DESC);

    CREATE TABLE IF NOT EXISTS warning_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id INTEGER NOT NULL,
      actor_id TEXT NOT NULL DEFAULT '',
      action_type TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (event_id) REFERENCES warning_events(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_warning_actions_event_time
      ON warning_actions (event_id, created_at ASC, id ASC);
  `)
}

function parseJson(value, fallback) {
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

function finiteLimit(limit) {
  const value = Number(limit)
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_LIMIT
  return Math.min(MAX_LIMIT, Math.floor(value))
}

function rowToSnapshot(row) {
  if (!row) return null
  return parseJson(row.snapshot_json, {})
}

function rowToTelemetry(row) {
  const snapshot = rowToSnapshot(row)
  return {
    id: Number(row.id),
    ...snapshot,
    timestamp: row.timestamp,
    sourceType: row.source_type,
    quality: row.quality,
    providerId: row.provider_id,
    storedAt: row.created_at
  }
}

function rowToWarning(row) {
  if (!row) return null
  const snapshot = parseJson(row.snapshot_json, {})
  const candidateNodes = Array.isArray(snapshot.candidateNodes)
    ? snapshot.candidateNodes
    : (snapshot.signals || []).flatMap((signal) => Array.isArray(signal?.candidateNodes) ? signal.candidateNodes : [])
  return {
    id: Number(row.id),
    eventKey: row.event_key,
    providerId: row.provider_id,
    ruleId: row.rule_id,
    signalIds: parseJson(row.signal_ids_json, []),
    severity: row.severity,
    state: row.state,
    sourceType: row.source_type,
    quality: row.quality,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    recoveredAt: row.recovered_at,
    acknowledgedAt: row.acknowledged_at,
    acknowledgedBy: row.acknowledged_by,
    acknowledgementNote: row.acknowledgement_note,
    candidateNodes,
    snapshot,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

function rowToAction(row) {
  if (!row) return null
  return {
    id: Number(row.id),
    eventId: Number(row.event_id),
    actorId: row.actor_id,
    actionType: row.action_type,
    note: row.note,
    payload: parseJson(row.payload_json, {}),
    createdAt: row.created_at
  }
}

function nowIso() {
  return new Date().toISOString()
}

function requireEvent(db, eventId) {
  const numericId = Number(eventId)
  if (!Number.isInteger(numericId) || numericId <= 0) {
    const error = new Error('预警事件 ID 无效。')
    error.code = 'WARNING_EVENT_ID_INVALID'
    throw error
  }
  const row = db.prepare('SELECT * FROM warning_events WHERE id = ?').get(numericId)
  if (!row) {
    const error = new Error('预警事件不存在。')
    error.code = 'WARNING_EVENT_NOT_FOUND'
    throw error
  }
  return row
}

export function saveTelemetrySnapshot(db, snapshot) {
  initializeTelemetrySchema(db)
  const normalized = validateTelemetrySnapshot(snapshot)
  const storedAt = nowIso()
  const result = db.prepare(`
    INSERT INTO telemetry_samples (provider_id, source_type, timestamp, quality, snapshot_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    normalized.providerId,
    normalized.sourceType,
    normalized.timestamp,
    normalized.quality,
    JSON.stringify(normalized),
    storedAt
  )
  return Number(result.lastInsertRowid)
}

export function listTelemetryHistory(db, { providerId = '', from = '', to = '', limit = DEFAULT_LIMIT } = {}) {
  initializeTelemetrySchema(db)
  const clauses = []
  const params = []
  if (String(providerId).trim()) {
    clauses.push('provider_id = ?')
    params.push(String(providerId).trim())
  }
  if (String(from).trim()) {
    clauses.push('timestamp >= ?')
    params.push(String(from))
  }
  if (String(to).trim()) {
    clauses.push('timestamp <= ?')
    params.push(String(to))
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  params.push(finiteLimit(limit))
  return db.prepare(`
    SELECT * FROM telemetry_samples
    ${where}
    ORDER BY timestamp ASC, id ASC
    LIMIT ?
  `).all(...params).map(rowToTelemetry)
}

export function saveWarningEvent(db, event) {
  initializeTelemetrySchema(db)
  const eventKey = String(event?.eventKey || '').trim()
  if (!eventKey) throw new Error('WarningEvent.eventKey is required')
  const timestamp = nowIso()
  const snapshot = event.snapshot || {}
  db.prepare(`
    INSERT INTO warning_events (
      event_key, provider_id, rule_id, signal_ids_json, severity, state,
      source_type, quality, first_seen_at, last_seen_at, recovered_at,
      snapshot_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(event_key) DO UPDATE SET
      provider_id = excluded.provider_id,
      rule_id = excluded.rule_id,
      signal_ids_json = excluded.signal_ids_json,
      severity = excluded.severity,
      state = excluded.state,
      source_type = excluded.source_type,
      quality = excluded.quality,
      last_seen_at = excluded.last_seen_at,
      recovered_at = excluded.recovered_at,
      snapshot_json = excluded.snapshot_json,
      updated_at = excluded.updated_at
  `).run(
    eventKey,
    String(event.providerId || snapshot.providerId || ''),
    String(event.ruleId || ''),
    JSON.stringify(Array.isArray(event.signalIds) ? event.signalIds : []),
    String(event.severity || 'warning'),
    String(event.state || 'active'),
    String(event.sourceType || snapshot.sourceType || ''),
    String(event.quality || snapshot.quality || ''),
    String(event.firstSeenAt || timestamp),
    String(event.lastSeenAt || timestamp),
    event.recoveredAt ? String(event.recoveredAt) : null,
    JSON.stringify(snapshot),
    String(event.createdAt || timestamp),
    timestamp
  )
  const row = db.prepare('SELECT * FROM warning_events WHERE event_key = ?').get(eventKey)
  return rowToWarning(row)
}

export function saveWarningEvents(db, events = []) {
  initializeTelemetrySchema(db)
  const input = Array.isArray(events) ? events : []
  const saved = []
  db.exec('BEGIN')
  try {
    for (const event of input) saved.push(saveWarningEvent(db, event))
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return saved
}

export function listWarningEvents(db, { providerId = '', state = '', limit = DEFAULT_LIMIT } = {}) {
  initializeTelemetrySchema(db)
  const clauses = []
  const params = []
  if (String(providerId).trim()) {
    clauses.push('provider_id = ?')
    params.push(String(providerId).trim())
  }
  if (String(state).trim()) {
    clauses.push('state = ?')
    params.push(String(state).trim())
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''
  params.push(finiteLimit(limit))
  return db.prepare(`
    SELECT * FROM warning_events
    ${where}
    ORDER BY last_seen_at DESC, id DESC
    LIMIT ?
  `).all(...params).map(rowToWarning)
}

function insertWarningAction(db, eventId, action, createdAt = nowIso()) {
  const result = db.prepare(`
    INSERT INTO warning_actions (event_id, actor_id, action_type, note, payload_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    Number(eventId),
    String(action?.actorId || ''),
    String(action?.actionType || action?.type || 'note'),
    String(action?.note || ''),
    JSON.stringify(action?.payload || {}),
    createdAt
  )
  return rowToAction(db.prepare('SELECT * FROM warning_actions WHERE id = ?').get(Number(result.lastInsertRowid)))
}

export function acknowledgeWarning(db, eventId, actorId, note = '') {
  initializeTelemetrySchema(db)
  const row = requireEvent(db, eventId)
  const timestamp = nowIso()
  db.exec('BEGIN')
  try {
    db.prepare(`
      UPDATE warning_events
      SET acknowledged_at = ?, acknowledged_by = ?, acknowledgement_note = ?, updated_at = ?
      WHERE id = ?
    `).run(timestamp, String(actorId || ''), String(note || ''), timestamp, Number(row.id))
    insertWarningAction(db, row.id, { actorId, type: 'acknowledge', note }, timestamp)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return rowToWarning(db.prepare('SELECT * FROM warning_events WHERE id = ?').get(Number(row.id)))
}

export function addWarningAction(db, eventId, action = {}) {
  initializeTelemetrySchema(db)
  const row = requireEvent(db, eventId)
  return insertWarningAction(db, row.id, action)
}

export function listWarningActions(db, eventId) {
  initializeTelemetrySchema(db)
  const row = requireEvent(db, eventId)
  return db.prepare('SELECT * FROM warning_actions WHERE event_id = ? ORDER BY created_at ASC, id ASC')
    .all(Number(row.id)).map(rowToAction)
}
