import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { initializeAgentSchema } from '../services/agent/schema.js'
import { createSecretStore } from '../security/secretStore.js'
import { createProviderProfileRepository } from '../services/agent/providerProfileRepository.js'
import { AGENT_ERROR_CODES } from '../services/agent/errors.js'

function catchCode(fn) { try { fn(); throw new Error('expected throw') } catch (e) { return e?.code } }
const KEY = '0123456789abcdef0123456789abcdef'

function sequentialUuid() { let n = 0; return () => `prof-${++n}` }
function fixedClock() { let t = 0; return () => new Date(t++ * 1000).toISOString() }

function makeRepo({ withAiConfig = false, legacyPayload = null } = {}) {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON; CREATE TABLE users (id TEXT PRIMARY KEY);')
  initializeAgentSchema(db)
  if (withAiConfig) {
    db.exec('CREATE TABLE IF NOT EXISTS ai_config (id INTEGER PRIMARY KEY CHECK (id = 1), payload TEXT NOT NULL, updated_at TEXT NOT NULL)')
    db.prepare('INSERT INTO ai_config (id, payload, updated_at) VALUES (1, ?, ?)')
      .run(JSON.stringify(legacyPayload || {}), new Date().toISOString())
  }
  const secretStore = createSecretStore({ db, masterKey: KEY, env: {} })
  const repo = createProviderProfileRepository(db, { secretStore, now: fixedClock(), randomUUID: sequentialUuid() })
  return { db, secretStore, repo }
}

describe('agent provider profile repository', () => {
  it('creates profiles, encrypts api keys, and redacts in public view', () => {
    const { db, repo } = makeRepo()
    const profile = repo.createProfile({
      name: 'OpenAI', providerType: 'openai-responses', baseUrl: 'https://api.openai.com', model: 'gpt-4o',
      apiKey: 'sk-secret', isPrimary: true
    })
    expect(profile.secretRef).toMatch(/^encrypted-db:/)
    const publicProfile = repo.toPublicProfile(profile)
    expect(publicProfile.hasSecret).toBe(true)
    expect(publicProfile.secretRefScheme).toBe('encrypted-db')
    expect(publicProfile.apiKey).toBeUndefined()
    expect(publicProfile.secretRef).toBeUndefined()
    expect(publicProfile.isPrimary).toBe(true)
    db.close()
  })

  it('rejects unsupported provider types', () => {
    const { db, repo } = makeRepo()
    expect(catchCode(() => repo.createProfile({ name: 'bad', providerType: 'anthropic', baseUrl: '', model: '' })))
      .toBe(AGENT_ERROR_CODES.TOOL_INPUT_INVALID)
    db.close()
  })

  it('enforces a single primary profile', () => {
    const { db, repo } = makeRepo()
    const first = repo.createProfile({ name: 'a', providerType: 'mock', baseUrl: '', model: '', isPrimary: true })
    repo.createProfile({ name: 'b', providerType: 'mock', baseUrl: '', model: '', isPrimary: true })
    const profiles = repo.listProfiles()
    expect(profiles.filter((p) => p.isPrimary)).toHaveLength(1)
    expect(profiles.find((p) => p.isPrimary).id).not.toBe(first.id)
    db.close()
  })

  it('updates and deletes profiles', () => {
    const { db, repo } = makeRepo()
    const profile = repo.createProfile({ name: 'a', providerType: 'mock', baseUrl: 'u', model: 'm' })
    const updated = repo.updateProfile(profile.id, { name: 'b', model: 'm2' })
    expect(updated.name).toBe('b')
    expect(updated.model).toBe('m2')
    expect(repo.deleteProfile(profile.id)).toBe(true)
    expect(repo.getProfile(profile.id)).toBeNull()
    db.close()
  })

  it('migrates legacy ai_config api key into an encrypted primary profile', () => {
    const legacy = { provider: 'openai', baseUrl: 'https://api.openai.com', model: 'gpt-4o', apiKey: 'sk-legacy', reasoningEffort: 'medium' }
    const { db, repo } = makeRepo({ withAiConfig: true, legacyPayload: legacy })
    const migrated = repo.migrateLegacyAiConfigSecret({ provider: 'openai', baseUrl: '', model: '', apiKey: '' })
    expect(migrated).not.toBeNull()
    expect(migrated.isPrimary).toBe(true)
    expect(migrated.providerType).toBe('openai-responses')
    expect(migrated.hasSecret).toBe(true)
    const payload = JSON.parse(db.prepare('SELECT payload FROM ai_config WHERE id = 1').get().payload)
    expect(payload.apiKey).toBeUndefined()
    expect(payload.model).toBe('gpt-4o')
    db.close()
  })

  it('skips migration when there is no legacy api key', () => {
    const { db, repo } = makeRepo({ withAiConfig: true, legacyPayload: { provider: 'openai', model: 'gpt-4o', baseUrl: 'u' } })
    expect(repo.migrateLegacyAiConfigSecret({})).toBeNull()
    db.close()
  })
})
