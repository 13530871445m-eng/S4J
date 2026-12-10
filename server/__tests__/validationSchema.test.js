import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import { initializeAuthSchema } from '../auth/schema.js'
import { initializeValidationSchema, VALIDATION_SCHEMA_VERSION } from '../validation/schema.js'
import { RESULT_STATUS, validateEvidenceRecord } from '../../shared/config/workbenchTrust.js'

const VALIDATION_TABLES = [
  'validation_projects',
  'validation_cases',
  'annotation_rounds',
  'annotation_case_metadata',
  'retrieval_judgments',
  'trace_nodes',
  'trace_edges',
  'review_decisions',
  'validation_runs',
  'validation_reports',
  'model_releases'
]

describe('validation schema and trust status', () => {
  it('accepts the internally-validated evidence state without changing qualified semantics', () => {
    expect(RESULT_STATUS.INTERNALLY_VALIDATED).toBe('internally-validated')
    expect(validateEvidenceRecord({
      id: 'evidence-internal-1',
      evidenceKind: 'validation-snapshot',
      sourceType: 'internal-validation',
      sourceRef: 'report:retrieval-trace-2026-01',
      sourceField: 'trace_nodes',
      text: '冻结快照中的证据节点',
      extractionMethod: 'adjudicated-validation-v1',
      validationStatus: 'internally-validated'
    }).validationStatus).toBe('internally-validated')
  })

  it('creates validation migrations through version 4 and all working/release tables idempotently', () => {
    const db = new DatabaseSync(':memory:')
    initializeAuthSchema(db, { now: () => '2026-07-13T00:00:00.000Z' })
    expect(initializeValidationSchema(db, { now: () => '2026-07-13T00:00:00.000Z' }))
      .toEqual({ appliedVersions: [2, 3, 4] })
    expect(initializeValidationSchema(db, { now: () => '2026-07-13T00:00:00.000Z' }))
      .toEqual({ appliedVersions: [] })

    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((row) => row.name)
    for (const table of VALIDATION_TABLES) expect(tables).toContain(table)
    expect(VALIDATION_SCHEMA_VERSION).toBe(4)
    expect(db.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((row) => row.version))
      .toEqual([1, 2, 3, 4])
    expect(db.prepare("PRAGMA table_info('model_releases')").all().filter((column) => column.pk > 0).map((column) => column.name))
      .toEqual(['model_id', 'model_version'])
    expect(db.prepare("PRAGMA foreign_key_list('review_decisions')").all().some((key) => key.table === 'users')).toBe(true)
    db.close()
  })

  it('initializes validation storage after auth schema and before API repositories', () => {
    const source = readFileSync(new URL('../applicationRuntime.js', import.meta.url), 'utf8')
    const auth = source.indexOf('initializeAuthSchema(db)')
    const validation = source.indexOf('initializeValidationSchema(db)')
    const repositories = source.indexOf('const userRepository = createUserRepository(db)')
    expect(source).toContain("from './validation/schema.js'")
    expect(validation).toBeGreaterThan(auth)
    expect(repositories).toBeGreaterThan(validation)
  })

  it('wires the real validation service and router into the server request chain', () => {
    const source = readFileSync(new URL('../applicationRuntime.js', import.meta.url), 'utf8')
    expect(source).toContain("from './validation/service.js'")
    expect(source).toContain("from './validation/freeze.js'")
    expect(source).toContain("from './validation/runtime.js'")
    expect(source).toContain('const validationRuntime = createValidationRuntime(db, {')
    expect(source).toContain('const validationService = createValidationService(db, {')
    expect(source).toContain('freezeProject: (projectId) => freezeValidationDataset(')
    expect(source).toContain('runProject: validationRuntime.runProject')
    expect(source).toContain('releaseReport: validationRuntime.releaseReport')
    expect(source).toContain('const apiRouter = buildApiRouter({')
    expect(source).toContain('service: validationService')
  })
})
