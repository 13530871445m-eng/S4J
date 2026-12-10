import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { initializeAuthSchema } from '../auth/schema.js'
import { initializeValidationSchema } from '../validation/schema.js'
import { initializeSpecialGasSchema, SPECIAL_GAS_SCHEMA_VERSION } from '../domains/specialGas/schema.js'

const databases = []
afterEach(() => { for (const db of databases.splice(0)) db.close() })

describe('special gas schema migration', () => {
  it('applies migration 5 after auth and validation and remains idempotent', () => {
    const db = new DatabaseSync(':memory:')
    databases.push(db)
    initializeAuthSchema(db)
    initializeValidationSchema(db)
    expect(initializeSpecialGasSchema(db).appliedVersions).toEqual([SPECIAL_GAS_SCHEMA_VERSION])
    expect(initializeSpecialGasSchema(db).appliedVersions).toEqual([])
    expect(db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((row) => row.version)).toEqual([1, 2, 3, 4, 5])
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'special_gas_%'").all().length).toBeGreaterThanOrEqual(6)
  })
})
