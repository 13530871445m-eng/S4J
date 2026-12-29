import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { initializeAuthSchema } from '../auth/schema.js'
import { initializeValidationSchema } from '../validation/schema.js'
import { initializeSpecialGasSchema } from '../domains/specialGas/schema.js'
import { initializeSpecialGasValidationSchema } from '../domains/specialGas/validation/schema.js'
import { initializeSpecialGasReportsSchema } from '../domains/specialGas/reports/schema.js'
import { createSpecialGasRepository } from '../domains/specialGas/repository.js'
import { createSpecialGasValidationRunner } from '../domains/specialGas/validation/runValidation.js'
import { createJobManager } from '../services/workbench/jobManager.js'

const databases = []
afterEach(() => { for (const db of databases.splice(0)) db.close() })

const thresholds = { releaseAnalyticRelativeErrorMax: 0.01, massBalanceRelativeResidualMax: 0.005, thresholdCrossingMaeSeconds: 1, interlockSequenceExactMatchRate: 1, fmeaMacroF1: 0.8, hazopMacroF1: 0.75, lopaIndependenceViolationRecall: 1, evidenceCompletenessRate: 0.95, unsupportedConclusionRateMax: 0.05 }

function setup() {
  const db = new DatabaseSync(':memory:')
  databases.push(db)
  initializeAuthSchema(db); initializeValidationSchema(db); initializeSpecialGasSchema(db); initializeSpecialGasValidationSchema(db); initializeSpecialGasReportsSchema(db)
  db.prepare("INSERT INTO users (id, username, display_name, password_hash, password_salt, password_params, role_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run('reviewer-1', 'reviewer', 'Reviewer', 'hash', 'salt', '{}', 'reviewer', 'now', 'now')
  db.prepare('INSERT INTO special_gas_validation_projects (id, status, handbook_hash, manifest_json, frozen_snapshot_hash, created_at, frozen_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run('special-gas-cabinet-v1', 'frozen', 'handbook-hash', JSON.stringify({ validationThresholds: thresholds, version: 1 }), 'snapshot-hash', 'now', 'now')
  for (let index = 0; index < 24; index += 1) {
    const caseId = `case-${index + 1}`
    const reference = { release: { massFlowKgS: 1 }, concentration: { releasedMassKg: [0, 1], massBalanceResidualKg: [0, 0] }, thresholdCrossings: [], interlock: { events: [] }, fmea: { labels: [] }, hazop: { labels: [] }, lopa: { independenceViolations: [] }, evidence: { required: [] }, conclusions: [{ id: `conclusion-${index + 1}`, evidenceRefs: ['source-1'] }] }
    db.prepare('INSERT INTO special_gas_validation_cases (project_id, case_id, material_id, scenario_json, reference_json, selection_order) VALUES (?, ?, ?, ?, ?, ?)').run('special-gas-cabinet-v1', caseId, 'hydrogen-v1', JSON.stringify({ scenarioType: 'normal' }), JSON.stringify(reference), index + 1)
    db.prepare('INSERT INTO special_gas_review_decisions (id, project_id, case_id, reviewer_id, decision_json, rationale, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(`review-${index + 1}`, 'special-gas-cabinet-v1', caseId, 'reviewer-1', JSON.stringify({ scenarioUsability: 'usable' }), 'reviewed', 'now')
  }
  for (const roundKey of ['round-a', 'round-b']) {
    db.prepare('INSERT INTO special_gas_annotation_rounds (id, project_id, round_key, status, handbook_hash, file_hash, payload_json, imported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(roundKey, 'special-gas-cabinet-v1', roundKey, 'complete', 'handbook-hash', `file-${roundKey}`, JSON.stringify(Array.from({ length: 24 }, (_, index) => ({ caseId: `case-${index + 1}` }))), 'now')
  }
  return { db, repository: createSpecialGasRepository(db, { now: () => '2026-07-15T00:00:00.000Z', randomUUID: (() => { let index = 0; return () => `generated-${++index}` })() }) }
}

describe('special gas validation persistence', () => {
  it('returns real cases, references, reviews, rounds, frozen snapshot and manifest without metrics injection', () => {
    const { repository } = setup()
    const fixture = repository.getValidationFixture('special-gas-cabinet-v1')
    expect(fixture.cases).toHaveLength(24)
    expect(fixture.cases[0]).toHaveProperty('reference.release.massFlowKgS', 1)
    expect(fixture.rounds.every((round) => round.status === 'complete')).toBe(true)
    expect(fixture.userReviews).toHaveLength(24)
    expect(fixture.frozenSnapshot).toMatchObject({ frozenSnapshotHash: 'snapshot-hash' })
    expect(fixture.manifest.validationThresholds).toEqual(thresholds)
    expect(fixture).not.toHaveProperty('metrics')
  })

  it('runs a frozen fixture through an injected case executor and persists a queryable report payload', async () => {
    const { repository } = setup()
    const runner = createSpecialGasValidationRunner({
      repository,
      caseExecutor: async (item) => ({ ...item.reference, evidence: { required: [], provided: [] } }),
      jobManager: createJobManager({ concurrency: 1 }),
      randomUUID: (() => { let index = 0; return () => `run-${++index}` })(),
      now: () => '2026-07-15T00:00:00.000Z'
    })
    const started = await runner.startRun('special-gas-cabinet-v1')
    const completed = await started.promise
    expect(completed.status).toBe('complete')
    const report = runner.getLatestReport('special-gas-cabinet-v1')
    expect(report).toMatchObject({ runId: 'run-1', validationStatus: 'internally-validated', frozenSnapshotHash: 'snapshot-hash', handbookHash: 'handbook-hash', modelVersion: 'special-gas-v1' })
    expect(report.reportJson).toContain('"resultHash"')
    expect(report.resultHash).toMatch(/^[a-f0-9]{64}$/)
  })
})
