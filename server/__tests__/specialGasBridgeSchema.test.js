import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { initializeAuthSchema } from '../auth/schema.js'
import { initializeValidationSchema } from '../validation/schema.js'
import { initializeSpecialGasSchema } from '../domains/specialGas/schema.js'
import { initializeSpecialGasValidationSchema } from '../domains/specialGas/validation/schema.js'
import { initializeSpecialGasReportsSchema } from '../domains/specialGas/reports/schema.js'
import { initializeAccidentCurationSchema } from '../services/workbench/accidentCurationSchema.js'
import { initializeSpecialGasBridgeSchema, SPECIAL_GAS_BRIDGE_SCHEMA_VERSION } from '../domains/specialGas/bridgeSchema.js'

const databases = []
afterEach(() => { for (const db of databases.splice(0)) db.close() })

function openDb() {
  const db = new DatabaseSync(':memory:')
  databases.push(db)
  return db
}

describe('special gas bridge schema v8', () => {
  it('rebuilds a legacy accident_measures table and stays idempotent', () => {
    const db = openDb()
    initializeAuthSchema(db)
    initializeValidationSchema(db)
    initializeSpecialGasSchema(db)
    initializeSpecialGasValidationSchema(db)
    initializeSpecialGasReportsSchema(db)
    db.exec(`
      CREATE TABLE accident_measures (
        id TEXT PRIMARY KEY,
        accident_id TEXT NOT NULL,
        measure_type TEXT NOT NULL,
        content TEXT NOT NULL,
        responsible TEXT,
        due_date TEXT,
        verify_method TEXT,
        status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        closed_at TEXT
      );
    `)
    db.prepare(`INSERT INTO accident_measures (id, accident_id, measure_type, content, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run('m-1', '28', '工程技术', '更换阀门', '待办', 'now', 'now')

    expect(() => initializeAccidentCurationSchema(db)).not.toThrow()
    expect(initializeSpecialGasBridgeSchema(db).appliedVersions).toEqual([SPECIAL_GAS_BRIDGE_SCHEMA_VERSION])
    expect(initializeSpecialGasBridgeSchema(db).appliedVersions).toEqual([])
    expect(db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((row) => row.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
    const columns = db.prepare('PRAGMA table_info(accident_measures)').all().map((row) => row.name)
    expect(columns).toEqual(expect.arrayContaining(['source_domain', 'source_ref_id', 'finding_link_id']))
    expect(db.prepare('SELECT accident_id, source_domain, source_ref_id FROM accident_measures WHERE id = ?').get('m-1')).toEqual({
      accident_id: '28',
      source_domain: 'accident',
      source_ref_id: '28'
    })
    db.prepare(`INSERT INTO accident_measures (id, accident_id, measure_type, content, status, created_at, updated_at, source_domain, source_ref_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run('m-2', null, '工程技术', '特气整改', '待办', 'now', 'now', 'special-gas', 'run-1')
    expect(db.prepare('SELECT accident_id FROM accident_measures WHERE id = ?').get('m-2').accident_id).toBeNull()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='special_gas_finding_links'").get()).toBeTruthy()
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='special_gas_case_evidence_links'").get()).toBeTruthy()
  })

  it('creates bridged tables directly on a fresh schema path', () => {
    const db = openDb()
    initializeAuthSchema(db)
    initializeValidationSchema(db)
    initializeSpecialGasSchema(db)
    initializeSpecialGasValidationSchema(db)
    initializeSpecialGasReportsSchema(db)
    initializeAccidentCurationSchema(db)
    expect(initializeSpecialGasBridgeSchema(db).appliedVersions).toEqual([8])
    const info = db.prepare('PRAGMA table_info(accident_measures)').all()
    expect(info.find((column) => column.name === 'accident_id').notnull).toBe(0)
    expect(db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((row) => row.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })
})
