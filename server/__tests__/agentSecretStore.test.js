import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { createSecretStore } from '../security/secretStore.js'
import { AGENT_ERROR_CODES } from '../services/agent/errors.js'

function catchCode(fn) { try { fn(); throw new Error('expected throw') } catch (e) { return e?.code } }
const KEY = '0123456789abcdef0123456789abcdef'

describe('agent secret store', () => {
  it('resolves env refs and round-trips encrypted secrets', () => {
    const db = new DatabaseSync(':memory:')
    const store = createSecretStore({ db, masterKey: KEY, env: { TEST_KEY: 'from-env' } })
    expect(store.resolve('env:TEST_KEY')).toBe('from-env')
    const ref = store.store('secret-value')
    expect(ref).toMatch(/^encrypted-db:/)
    expect(store.resolve(ref)).toBe('secret-value')
    db.close()
  })

  it('rejects persistent secret creation without a master key', () => {
    const db = new DatabaseSync(':memory:')
    expect(catchCode(() => createSecretStore({ db, masterKey: '', env: {} }).store('secret')))
      .toBe(AGENT_ERROR_CODES.SECRET_STORE_UNAVAILABLE)
    db.close()
  })

  it('rejects missing env vars, unknown schemes, and missing secrets', () => {
    const db = new DatabaseSync(':memory:')
    const store = createSecretStore({ db, masterKey: KEY, env: {} })
    expect(catchCode(() => store.resolve('env:MISSING'))).toBe(AGENT_ERROR_CODES.SECRET_STORE_UNAVAILABLE)
    expect(catchCode(() => store.resolve('unknown:x'))).toBe(AGENT_ERROR_CODES.SECRET_STORE_UNAVAILABLE)
    expect(catchCode(() => store.resolve('encrypted-db:missing'))).toBe(AGENT_ERROR_CODES.SECRET_STORE_UNAVAILABLE)
    db.close()
  })

  it('uses a fresh IV per secret so identical inputs produce different ciphertexts', () => {
    const db = new DatabaseSync(':memory:')
    const store = createSecretStore({ db, masterKey: KEY, env: {} })
    const ref1 = store.store('same')
    const ref2 = store.store('same')
    expect(ref1).not.toBe(ref2)
    expect(store.resolve(ref1)).toBe('same')
    expect(store.resolve(ref2)).toBe('same')
    db.close()
  })
})
