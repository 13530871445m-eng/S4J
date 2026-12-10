import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { initializeAuthSchema } from '../auth/schema.js'
import { initializeValidationSchema } from '../validation/schema.js'
import { initializeSpecialGasSchema } from '../domains/specialGas/schema.js'
import { initializeSpecialGasValidationSchema } from '../domains/specialGas/validation/schema.js'
import { initializeSpecialGasReportsSchema } from '../domains/specialGas/reports/schema.js'

const databases = []
afterEach(() => { for (const db of databases.splice(0)) db.close() })

describe('special gas validation schema', () => {
  it('keeps validation migration 6 and applies report payload migration 7 idempotently', () => {
    const db = new DatabaseSync(':memory:')
    databases.push(db)
    initializeAuthSchema(db); initializeValidationSchema(db); initializeSpecialGasSchema(db)
    expect(initializeSpecialGasValidationSchema(db).appliedVersions).toEqual([6])
    expect(initializeSpecialGasValidationSchema(db).appliedVersions).toEqual([])
    expect(initializeSpecialGasReportsSchema(db).appliedVersions).toEqual([7])
    expect(initializeSpecialGasReportsSchema(db).appliedVersions).toEqual([])
    expect(db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((row) => row.version)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(db.prepare('PRAGMA table_info(special_gas_reports)').all().map((row) => row.name)).toContain('report_json')
  })
})
