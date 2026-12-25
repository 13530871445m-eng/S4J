import { normalizeText } from '../../shared/utils/dataFormat.js'
import { DEFAULT_AI_CONFIG } from '../../shared/config/aiConfig.js'
import { DEFAULT_LEC_CONFIG } from '../../shared/config/lecConfig.js'
import { assertNoHeuristicBackfill } from '../../shared/services/heuristicBackfill.js'

export function createWorkspaceRepository({
  db,
  hashText,
  stableStringify,
  invalidateAnalysisState
}) {
function getCachedAnalysis(cacheType, cacheKey, datasetSignature) {
  const row = db.prepare(`
    SELECT result_json, updated_at, elapsed_ms
    FROM analysis_cache
    WHERE cache_type = ? AND cache_key = ? AND dataset_signature = ?
  `).get(cacheType, cacheKey, datasetSignature)

  if (!row) {
    return null
  }

  return {
    result: JSON.parse(row.result_json),
    updatedAt: row.updated_at,
    elapsedMs: row.elapsed_ms
  }
}

function saveAnalysisCache({ cacheType, cacheKey, datasetSignature, accidentId = null, payload = {}, result, status = 'ok', elapsedMs = null }) {
  const nowIso = new Date().toISOString()
  db.prepare(`
    INSERT INTO analysis_cache (
      cache_key, cache_type, dataset_signature, accident_id,
      payload_json, result_json, status, elapsed_ms, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET
      cache_type = excluded.cache_type,
      dataset_signature = excluded.dataset_signature,
      accident_id = excluded.accident_id,
      payload_json = excluded.payload_json,
      result_json = excluded.result_json,
      status = excluded.status,
      elapsed_ms = excluded.elapsed_ms,
      updated_at = excluded.updated_at
  `).run(
    cacheKey,
    cacheType,
    datasetSignature,
    accidentId == null ? null : String(accidentId),
    JSON.stringify(payload),
    JSON.stringify(result),
    status,
    elapsedMs == null ? null : Number(elapsedMs),
    nowIso,
    nowIso
  )
}

function clearAnalysisCache() {
  return db.prepare('DELETE FROM analysis_cache').run().changes ?? 0
}

let cachedAccidents = null

function invalidateAccidentCache() {
  cachedAccidents = null
}

function getAllAccidents() {
  if (!cachedAccidents) {
    cachedAccidents = db.prepare('SELECT payload FROM accidents ORDER BY imported_at ASC, external_id ASC')
      .all()
      .map((row) => JSON.parse(row.payload))
  }
  return structuredClone(cachedAccidents)
}

function getAccidentName(accident) {
  return accident?.['事故名称'] || ''
}

let selectAccidentByExternalIdStmt = null

function getAccidentByExternalId(externalId) {
  if (!selectAccidentByExternalIdStmt) {
    selectAccidentByExternalIdStmt = db.prepare('SELECT payload FROM accidents WHERE external_id = ?')
  }
  const row = selectAccidentByExternalIdStmt.get(String(externalId))
  if (!row?.payload) return null
  try {
    return JSON.parse(row.payload)
  } catch {
    return null
  }
}

function resolveAccidentReference(reference = {}) {
  const accidentId = Number(reference?.accidentId)
  const accidentName = normalizeText(reference?.accidentName)
  let accident = Number.isFinite(accidentId) ? getAccidentByExternalId(accidentId) : null
  let accidents = null
  const allAccidents = () => {
    if (!accidents) accidents = getAllAccidents()
    return accidents
  }

  if (!accident && accidentName) {
    const items = allAccidents()
    accident = items.find((item) => normalizeText(getAccidentName(item)) === accidentName)
      || items.find((item) => normalizeText(getAccidentName(item)).includes(accidentName))
      || null
  }

  return {
    get accidents() {
      return allAccidents()
    },
    accident: accident || reference?.accident || null
  }
}

function getAllRiskPoints() {
  return db.prepare('SELECT payload FROM risk_points ORDER BY risk_score DESC, updated_at DESC, created_at DESC')
    .all()
    .map((row) => JSON.parse(row.payload))
}

function getLecConfig() {
  const row = db.prepare('SELECT payload FROM lec_config WHERE id = 1').get()
  return row ? JSON.parse(row.payload) : structuredClone(DEFAULT_LEC_CONFIG)
}

function getAiConfig(includeSecrets = false) {
  const row = db.prepare('SELECT payload FROM ai_config WHERE id = 1').get()
  const config = row ? JSON.parse(row.payload) : DEFAULT_AI_CONFIG
  const resolved = {
    provider: config.provider || DEFAULT_AI_CONFIG.provider,
    baseUrl: config.baseUrl || DEFAULT_AI_CONFIG.baseUrl,
    model: config.model || DEFAULT_AI_CONFIG.model,
    apiKey: process.env.OPENAI_API_KEY || config.apiKey || '',
    reasoningEffort: config.reasoningEffort || DEFAULT_AI_CONFIG.reasoningEffort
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

function saveAiConfig(config) {
  const current = getAiConfig(true)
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

  return getAiConfig(false)
}

function getAccidentById(accidentId) {
  return getAccidentByExternalId(accidentId)
}

function runInTransaction(fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function updateAccident(accidentId, patch = {}) {
  const current = getAccidentByExternalId(accidentId)
  if (!current) return null
  const next = {
    ...current,
    ...patch,
    id: current.id ?? accidentId
  }
  const importedAt = new Date().toISOString()
  runInTransaction(() => {
    db.prepare(`
      INSERT INTO accidents (external_id, source_name, payload, imported_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(external_id) DO UPDATE SET
        payload = excluded.payload,
        imported_at = excluded.imported_at
    `).run(String(accidentId), 'manual-edit', JSON.stringify(next), importedAt)
    clearAnalysisCache()
  })
  invalidateAccidentCache()
  invalidateAnalysisState()
  return structuredClone(next)
}

function deleteAccident(accidentId) {
  const current = getAccidentByExternalId(accidentId)
  if (!current) return false
  runInTransaction(() => {
    db.prepare('DELETE FROM accidents WHERE external_id = ?').run(String(accidentId))
    clearAnalysisCache()
  })
  invalidateAccidentCache()
  invalidateAnalysisState()
  return true
}

function saveAccidents(accidents, sourceName = 'manual-import') {
  assertNoHeuristicBackfill(accidents, '导入数据')
  const importedAt = new Date().toISOString()
  const totalChanges = runInTransaction(() => {
    let changes = 0
    const stmt = db.prepare(`
      INSERT INTO accidents (external_id, source_name, payload, imported_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(external_id) DO UPDATE SET
        source_name = excluded.source_name,
        payload = excluded.payload,
        imported_at = excluded.imported_at
      WHERE accidents.source_name <> excluded.source_name
        OR accidents.payload <> excluded.payload
    `)
    accidents.forEach((accident, index) => {
      const externalId = String(accident.id ?? index + 1)
      const runResult = stmt.run(externalId, sourceName, JSON.stringify(accident), importedAt)
      changes += runResult?.changes ?? 0
    })
    if (changes > 0) {
      clearAnalysisCache()
    }
    return changes
  })

  if (totalChanges > 0) {
    invalidateAccidentCache()
    invalidateAnalysisState()
  }

  return {
    changed: totalChanges > 0,
    changes: totalChanges
  }
}

function saveRiskPoint(point) {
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

function deleteRiskPoint(id) {
  db.prepare('DELETE FROM risk_points WHERE id = ?').run(id)
}

function clearWorkspaceData() {
  runInTransaction(() => {
    db.exec('DELETE FROM accidents')
    db.exec('DELETE FROM risk_points')
    clearAnalysisCache()
  })
  invalidateAccidentCache()
  invalidateAnalysisState()
}

function logAiRun(kind, requestPayload, responsePayload) {
  db.prepare(`
    INSERT INTO ai_runs (kind, request_payload, response_payload, created_at)
    VALUES (?, ?, ?, ?)
  `).run(kind, JSON.stringify(requestPayload), JSON.stringify(responsePayload), new Date().toISOString())
}
  return {
    getCachedAnalysis,
    saveAnalysisCache,
    clearAnalysisCache,
    getAllAccidents,
    getAccidentById,
    updateAccident,
    deleteAccident,
    resolveAccidentReference,
    getAllRiskPoints,
    getLecConfig,
    getAiConfig,
    saveAiConfig,
    saveAccidents,
    saveRiskPoint,
    deleteRiskPoint,
    clearWorkspaceData,
    logAiRun
  }
}
