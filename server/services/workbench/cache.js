import { createHash } from 'node:crypto'

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function buildCacheKey({ cacheType, scopeKey, datasetSignature, algorithmVersion, schemaVersion }) {
  const raw = stableStringify({ cacheType, scopeKey, datasetSignature, algorithmVersion, schemaVersion })
  return `${cacheType}:${createHash('sha1').update(raw).digest('hex')}`
}

function parseJson(value, fallback) {
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

export function createWorkbenchCache({ db, now = () => new Date() }) {
  if (!db) throw new Error('createWorkbenchCache requires db')

  function get(input) {
    const cacheKey = buildCacheKey(input)
    const row = db.prepare(`
      SELECT cache_key, cache_type, dataset_signature, accident_id, payload_json,
             result_json, status, elapsed_ms, created_at, updated_at
      FROM analysis_cache
      WHERE cache_key = ?
    `).get(cacheKey)
    if (!row) return null
    return {
      cacheKey: row.cache_key,
      cacheType: row.cache_type,
      datasetSignature: row.dataset_signature,
      accidentId: row.accident_id,
      payload: parseJson(row.payload_json, {}),
      result: parseJson(row.result_json, null),
      status: row.status,
      elapsedMs: row.elapsed_ms,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }
  }

  function set(input) {
    const cacheKey = buildCacheKey(input)
    const timestamp = now()
    const iso = timestamp instanceof Date ? timestamp.toISOString() : new Date(timestamp).toISOString()
    const payload = {
      scopeKey: String(input.scopeKey ?? ''),
      algorithmVersion: String(input.algorithmVersion ?? ''),
      ...(input.payload || {})
    }
    db.prepare(`
      INSERT INTO analysis_cache (
        cache_key, cache_type, dataset_signature, accident_id, payload_json,
        result_json, status, elapsed_ms, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(cache_key) DO UPDATE SET
        accident_id = excluded.accident_id,
        payload_json = excluded.payload_json,
        result_json = excluded.result_json,
        status = excluded.status,
        elapsed_ms = excluded.elapsed_ms,
        updated_at = excluded.updated_at
    `).run(
      cacheKey,
      input.cacheType,
      input.datasetSignature,
      input.accidentId == null ? null : String(input.accidentId),
      JSON.stringify(payload),
      JSON.stringify(input.result ?? null),
      input.status || 'ready',
      Number.isFinite(Number(input.elapsedMs)) ? Number(input.elapsedMs) : null,
      iso,
      iso
    )
    return get(input)
  }

  function removeByDataset(datasetSignature) {
    return db.prepare('DELETE FROM analysis_cache WHERE dataset_signature = ?').run(datasetSignature).changes ?? 0
  }

  return { get, set, removeByDataset, buildKey: buildCacheKey }
}

export { buildCacheKey }
