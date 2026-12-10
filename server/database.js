/**
 * server/database.js — SQLite 数据库操作
 * 所有函数接受 db 实例作为显式参数
 */
import { normalizeText } from '../shared/utils/dataFormat.js'
import { initializeTelemetrySchema } from './services/workbench/telemetryRepository.js'
import { initializeAgentSchema } from './services/agent/schema.js'

export function initializeDatabase(db, defaultLecConfig, defaultAiConfig) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS risk_points (
      id TEXT PRIMARY KEY,
      name TEXT,
      risk_score REAL,
      payload TEXT NOT NULL,
      created_at TEXT,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS lec_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      request_payload TEXT NOT NULL,
      response_payload TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS accidents (
      external_id TEXT PRIMARY KEY,
      source_name TEXT,
      payload TEXT NOT NULL,
      imported_at TEXT
    );
  `)

  initializeTelemetrySchema(db)

  initializeAgentSchema(db)

  if (!db.prepare('SELECT payload FROM lec_config WHERE id = 1').get()) {
    db.prepare('INSERT INTO lec_config (id, payload, updated_at) VALUES (1, ?, ?)')
      .run(JSON.stringify(defaultLecConfig), new Date().toISOString())
  }

  if (!db.prepare('SELECT payload FROM ai_config WHERE id = 1').get()) {
    db.prepare('INSERT INTO ai_config (id, payload, updated_at) VALUES (1, ?, ?)')
      .run(JSON.stringify(defaultAiConfig), new Date().toISOString())
  }
}

export function getAllAccidents(db) {
  return db.prepare('SELECT payload FROM accidents ORDER BY imported_at ASC, external_id ASC')
    .all()
    .map((row) => JSON.parse(row.payload))
}

export function getAccidentName(accident) {
  return accident?.['事故名称'] || ''
}

export function resolveAccidentReference(db, reference = {}) {
  const accidents = getAllAccidents(db)
  const accidentId = Number(reference?.accidentId)
  const accidentName = normalizeText(reference?.accidentName)

  const accident = Number.isFinite(accidentId)
    ? accidents.find((item) => Number(item?.id) === accidentId)
    : accidentName
      ? accidents.find((item) => normalizeText(getAccidentName(item)) === accidentName)
        || accidents.find((item) => normalizeText(getAccidentName(item)).includes(accidentName))
      : null

  return {
    accidents,
    accident: accident || reference?.accident || null
  }
}

export function getAllRiskPoints(db) {
  return db.prepare('SELECT payload FROM risk_points ORDER BY risk_score DESC, updated_at DESC, created_at DESC')
    .all()
    .map((row) => JSON.parse(row.payload))
}

export function getLecConfig(db, defaultLecConfig) {
  const row = db.prepare('SELECT payload FROM lec_config WHERE id = 1').get()
  return row ? JSON.parse(row.payload) : defaultLecConfig
}

export function getAiConfig(db, defaultAiConfig, includeSecrets = false) {
  const row = db.prepare('SELECT payload FROM ai_config WHERE id = 1').get()
  const config = row ? JSON.parse(row.payload) : defaultAiConfig
  const resolved = {
    provider: config.provider || defaultAiConfig.provider,
    baseUrl: config.baseUrl || defaultAiConfig.baseUrl,
    model: config.model || defaultAiConfig.model,
    apiKey: process.env.OPENAI_API_KEY || config.apiKey || '',
    reasoningEffort: config.reasoningEffort || defaultAiConfig.reasoningEffort
  }

  if (includeSecrets) {
    return resolved
  }

  return {
    provider: resolved.provider,
    baseUrl: resolved.baseUrl,
    model: resolved.model,
    reasoningEffort: resolved.reasoningEffort,
    hasApiKey: Boolean(resolved.apiKey),
    apiKeyPreview: resolved.apiKey ? `${resolved.apiKey.slice(0, 6)}...${resolved.apiKey.slice(-4)}` : ''
  }
}

export function saveAiConfig(db, config, defaultAiConfig) {
  const current = getAiConfig(db, defaultAiConfig, true)
  const nextConfig = {
    ...current,
    ...config,
    apiKey: typeof config.apiKey === 'string' ? config.apiKey.trim() : current.apiKey
  }
  db.prepare(`
    INSERT INTO ai_config (id, payload, updated_at)
    VALUES (1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
  `).run(JSON.stringify(nextConfig), new Date().toISOString())
  return getAiConfig(db, defaultAiConfig, false)
}

export function saveAccidents(db, accidents, sourceName = 'manual-import') {
  const importedAt = new Date().toISOString()
  db.exec('BEGIN')
  try {
    const stmt = db.prepare(`
      INSERT INTO accidents (external_id, source_name, payload, imported_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(external_id) DO UPDATE SET
        source_name = excluded.source_name,
        payload = excluded.payload,
        imported_at = excluded.imported_at
    `)
    for (let i = 0; i < accidents.length; i++) {
      const accident = accidents[i]
      const externalId = String(accident.id ?? i + 1)
      stmt.run(externalId, sourceName, JSON.stringify(accident), importedAt)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function saveRiskPoint(db, point) {
  const payload = {
    ...point,
    updatedAt: point.updatedAt || new Date().toISOString()
  }
  db.prepare(`
    INSERT INTO risk_points (id, name, risk_score, payload, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      risk_score = excluded.risk_score,
      payload = excluded.payload,
      updated_at = excluded.updated_at
  `).run(
    payload.id,
    payload.name || '',
    Number(payload.residualRiskValue ?? payload.initialRiskValue ?? payload.D ?? 0),
    JSON.stringify(payload),
    payload.createdAt || new Date().toISOString(),
    payload.updatedAt
  )
  return payload
}

export function deleteRiskPoint(db, id) {
  db.prepare('DELETE FROM risk_points WHERE id = ?').run(id)
}

export function clearWorkspaceData(db) {
  // v1.2（B1）：两条 DELETE 必须在事务内，避免部分失败导致 accidents 已清而 risk_points 残留
  db.exec('BEGIN')
  try {
    db.exec('DELETE FROM accidents')
    db.exec('DELETE FROM risk_points')
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function logAiRun(db, kind, requestPayload, responsePayload) {
  db.prepare(
    'INSERT INTO ai_runs (kind, request_payload, response_payload, created_at) VALUES (?, ?, ?, ?)'
  ).run(kind, JSON.stringify(requestPayload), JSON.stringify(responsePayload), new Date().toISOString())
}
