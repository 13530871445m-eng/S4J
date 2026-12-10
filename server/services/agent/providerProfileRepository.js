import { AgentError, AGENT_ERROR_CODES } from './errors.js'

const PROVIDER_TYPES = Object.freeze(['openai-responses', 'openai-chat', 'openai-compatible', 'ollama', 'mock'])

function parseJson(value, fallback) {
  if (value == null || value === '') return fallback
  try { return JSON.parse(value) } catch { return fallback }
}

function toBool(value) { return value === 1 || value === true }

function mapLegacyProvider(provider) {
  if (provider === 'ollama') return 'ollama'
  if (provider === 'mock') return 'mock'
  if (provider === 'openai') return 'openai-responses'
  return 'openai-compatible'
}

function secretRefScheme(ref) {
  if (typeof ref !== 'string' || ref.length === 0) return null
  const idx = ref.indexOf(':')
  return idx > 0 ? ref.slice(0, idx) : null
}

function rowToProfile(row) {
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    providerType: row.provider_type,
    baseUrl: row.base_url,
    model: row.model,
    secretRef: row.secret_ref,
    capabilityOverrides: parseJson(row.capability_overrides_json, {}),
    isPrimary: toBool(row.is_primary),
    isFallback: toBool(row.is_fallback),
    enabled: toBool(row.enabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export function createProviderProfileRepository(db, { secretStore, now = () => new Date().toISOString(), randomUUID } = {}) {
  if (!db || typeof db.exec !== 'function') throw new TypeError('A SQLite database is required')
  if (!secretStore) throw new TypeError('secretStore is required')
  if (typeof randomUUID !== 'function') throw new TypeError('randomUUID is required')

  function requireValidType(providerType) {
    if (!PROVIDER_TYPES.includes(providerType)) {
      throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, `不支持的 Provider 类型：${providerType}`, { statusCode: 400 })
    }
  }

  function resolveSecretRef({ apiKey, secretRef }) {
    if (typeof apiKey === 'string' && apiKey.length > 0) return secretStore.store(apiKey)
    if (typeof secretRef === 'string' && secretRef.length > 0) return secretRef
    return ''
  }

  function clearOtherPrimaries(excludeId = null) {
    if (excludeId) {
      db.prepare('UPDATE agent_provider_profiles SET is_primary = 0 WHERE is_primary = 1 AND id != ?').run(excludeId)
    } else {
      db.exec('UPDATE agent_provider_profiles SET is_primary = 0 WHERE is_primary = 1')
    }
  }

  function createProfile({ name, providerType, baseUrl, model, apiKey, secretRef, capabilityOverrides = {}, isPrimary = false, isFallback = false, enabled = true }) {
    requireValidType(providerType)
    const resolvedRef = resolveSecretRef({ apiKey, secretRef })
    const id = randomUUID()
    const ts = now()
    db.exec('BEGIN IMMEDIATE')
    try {
      if (isPrimary) clearOtherPrimaries()
      db.prepare(`
        INSERT INTO agent_provider_profiles
          (id, name, provider_type, base_url, model, secret_ref, capability_overrides_json,
           is_primary, is_fallback, enabled, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id, name, providerType, baseUrl, model, resolvedRef, JSON.stringify(capabilityOverrides),
        isPrimary ? 1 : 0, isFallback ? 1 : 0, enabled ? 1 : 0, ts, ts
      )
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return rowToProfile(db.prepare('SELECT * FROM agent_provider_profiles WHERE id = ?').get(id))
  }

  function listProfiles({ includeDisabled = true } = {}) {
    const sql = includeDisabled
      ? 'SELECT * FROM agent_provider_profiles ORDER BY is_primary DESC, updated_at DESC'
      : 'SELECT * FROM agent_provider_profiles WHERE enabled = 1 ORDER BY is_primary DESC, updated_at DESC'
    return db.prepare(sql).all().map(rowToProfile)
  }

  function getProfile(id) {
    return rowToProfile(db.prepare('SELECT * FROM agent_provider_profiles WHERE id = ?').get(id))
  }

  function updateProfile(id, fields = {}) {
    const current = getProfile(id)
    if (!current) throw new AgentError(AGENT_ERROR_CODES.SESSION_NOT_FOUND, 'Provider Profile 不存在。', { statusCode: 404 })
    if (fields.providerType) requireValidType(fields.providerType)
    const resolvedRef = resolveSecretRef({ apiKey: fields.apiKey, secretRef: fields.secretRef })
    const next = {
      name: fields.name ?? current.name,
      providerType: fields.providerType ?? current.providerType,
      baseUrl: fields.baseUrl ?? current.baseUrl,
      model: fields.model ?? current.model,
      secretRef: resolvedRef || (fields.apiKey === '' ? '' : current.secretRef),
      capabilityOverrides: fields.capabilityOverrides != null ? fields.capabilityOverrides : current.capabilityOverrides,
      isPrimary: fields.isPrimary ?? current.isPrimary,
      isFallback: fields.isFallback ?? current.isFallback,
      enabled: fields.enabled ?? current.enabled
    }
    const ts = now()
    db.exec('BEGIN IMMEDIATE')
    try {
      if (next.isPrimary) clearOtherPrimaries(id)
      db.prepare(`
        UPDATE agent_provider_profiles SET
          name = ?, provider_type = ?, base_url = ?, model = ?, secret_ref = ?,
          capability_overrides_json = ?, is_primary = ?, is_fallback = ?, enabled = ?, updated_at = ?
        WHERE id = ?
      `).run(
        next.name, next.providerType, next.baseUrl, next.model, next.secretRef,
        JSON.stringify(next.capabilityOverrides), next.isPrimary ? 1 : 0, next.isFallback ? 1 : 0,
        next.enabled ? 1 : 0, ts, id
      )
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return getProfile(id)
  }

  function deleteProfile(id) {
    const result = db.prepare('DELETE FROM agent_provider_profiles WHERE id = ?').run(id)
    return result.changes > 0
  }

  function toPublicProfile(profile) {
    if (!profile) return null
    return {
      id: profile.id,
      name: profile.name,
      providerType: profile.providerType,
      baseUrl: profile.baseUrl,
      model: profile.model,
      secretRefScheme: secretRefScheme(profile.secretRef),
      hasSecret: Boolean(profile.secretRef),
      capabilityOverrides: profile.capabilityOverrides,
      isPrimary: profile.isPrimary,
      isFallback: profile.isFallback,
      enabled: profile.enabled,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt
    }
  }

  function migrateLegacyAiConfigSecret(defaultAiConfig) {
    const row = db.prepare('SELECT payload FROM ai_config WHERE id = 1').get()
    const payload = row ? parseJson(row.payload, {}) : { ...(defaultAiConfig || {}) }
    const apiKey = payload.apiKey
    if (typeof apiKey !== 'string' || apiKey.length === 0) return null

    const providerType = mapLegacyProvider(payload.provider)
    const secretRef = secretStore.store(apiKey)
    const ts = now()
    const existingPrimary = db.prepare('SELECT * FROM agent_provider_profiles WHERE is_primary = 1').get()

    db.exec('BEGIN IMMEDIATE')
    try {
      if (existingPrimary) {
        db.prepare(`
          UPDATE agent_provider_profiles SET
            provider_type = ?, base_url = ?, model = ?, secret_ref = ?, updated_at = ?
          WHERE id = ?
        `).run(providerType, payload.baseUrl || '', payload.model || '', secretRef, ts, existingPrimary.id)
      } else {
        const id = randomUUID()
        db.prepare(`
          INSERT INTO agent_provider_profiles
            (id, name, provider_type, base_url, model, secret_ref, capability_overrides_json,
             is_primary, is_fallback, enabled, created_at, updated_at)
          VALUES (?, 'legacy', ?, ?, ?, ?, '{}', 1, 0, 1, ?, ?)
        `).run(id, providerType, payload.baseUrl || '', payload.model || '', secretRef, ts, ts)
      }
      const nextPayload = { ...payload }
      delete nextPayload.apiKey
      db.prepare('UPDATE ai_config SET payload = ?, updated_at = ? WHERE id = 1')
        .run(JSON.stringify(nextPayload), ts)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return toPublicProfile(listProfiles().find((p) => p.isPrimary) || null)
  }

  return {
    createProfile, listProfiles, getProfile, updateProfile, deleteProfile,
    toPublicProfile, migrateLegacyAiConfigSecret, PROVIDER_TYPES
  }
}
