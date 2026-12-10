import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { initializeAuthSchema } from '../auth/schema.js'
import { initializeValidationSchema } from '../validation/schema.js'
import { initializeSpecialGasSchema } from '../domains/specialGas/schema.js'
import { initializeSpecialGasValidationSchema } from '../domains/specialGas/validation/schema.js'
import { createSpecialGasReviewService } from '../domains/specialGas/validation/reviewService.js'
import { Router } from '../routes/router.js'
import registerSpecialGasValidation from '../routes/specialGasValidation.js'

const databases = []
afterEach(() => { for (const db of databases.splice(0)) db.close() })

function setup() {
  const db = new DatabaseSync(':memory:')
  databases.push(db)
  initializeAuthSchema(db); initializeValidationSchema(db); initializeSpecialGasSchema(db); initializeSpecialGasValidationSchema(db)
  db.prepare("INSERT INTO users (id, username, display_name, password_hash, password_salt, password_params, role_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run('reviewer-1', 'reviewer', 'Reviewer', 'hash', 'salt', '{}', 'reviewer', 'now', 'now')
  db.prepare('INSERT INTO special_gas_validation_projects (id, status, handbook_hash, manifest_json, created_at) VALUES (?, ?, ?, ?, ?)').run('special-gas-cabinet-v1', 'draft', 'h', '{}', 'now')
  db.prepare('INSERT INTO special_gas_validation_cases (project_id, case_id, material_id, scenario_json, reference_json, selection_order) VALUES (?, ?, ?, ?, ?, ?)').run('special-gas-cabinet-v1', 'case-1', 'hydrogen-v1', '{"scenarioType":"micro-leak"}', '{"answer":"hidden"}', 1)
  return createSpecialGasReviewService({ db, now: () => '2026-07-14T00:00:00.000Z', randomUUID: (() => { let i = 0; return () => `review-${++i}` })() })
}

const completeDecision = () => ({ scenarioUsability: 'usable', failureModes: ['leak'], hazopDeviation: ['more pressure'], barrierIndependence: 'reviewed', lopaQuantifiability: 'not-quantifiable', fmea: [{ failureMode: 'leak' }], hazop: [{ deviation: 'more pressure' }], lopa: { quantifiable: false }, evidenceRefs: ['e-1'], certainty: 'medium', uncertaintyReasons: ['candidate source'], rationale: '依据场景记录完成复核' })

describe('special gas validation review service', () => {
  it('hides algorithm output before review and refuses overwrite', async () => {
    const service = setup()
    const before = await service.getReviewPacket('special-gas-cabinet-v1', 'case-1', { reviewerId: 'reviewer-1' })
    expect(before).not.toHaveProperty('algorithmOutput')
    await service.saveReview('special-gas-cabinet-v1', { caseId: 'case-1', decision: completeDecision() }, { reviewerId: 'reviewer-1' })
    await expect(service.saveReview('special-gas-cabinet-v1', { caseId: 'case-1', decision: completeDecision() }, { reviewerId: 'reviewer-1' })).rejects.toMatchObject({ code: 'REVIEW_IMMUTABLE' })
  })

  it('registers case, freeze, run and report endpoints with read/write permissions', async () => {
    const sent = []
    const runner = {
      freezeProject: vi.fn(async () => ({ status: 'frozen' })),
      startRun: vi.fn(async () => ({ id: 'run-1', status: 'running' })),
      getRun: vi.fn(() => ({ id: 'run-1', status: 'complete' })),
      getLatestReport: vi.fn(() => ({ id: 'report-1', validationStatus: 'research' }))
    }
    const reviewService = { listReviewCases: vi.fn(() => [{ caseId: 'case-1' }]), getReviewPacket: vi.fn(() => ({ caseId: 'case-1' })), saveReview: vi.fn() }
    const router = new Router()
    registerSpecialGasValidation(router, { specialGasReviewService: reviewService, specialGasValidationRunner: runner, sendJson: (_res, status, body) => sent.push({ status, body }), readJsonBody: async (req) => req.body })
    const req = { auth: { user: { id: 'reviewer-1', permissions: ['validation.read', 'validation.run', 'validation.annotate'] } }, body: {} }
    await router.resolve('GET', '/api/domains/special-gas/validation/projects/project-1/cases').handler(req, {}, null, { id: 'project-1' })
    await router.resolve('POST', '/api/domains/special-gas/validation/projects/project-1/freeze').handler(req, {}, null, { id: 'project-1' })
    await router.resolve('POST', '/api/domains/special-gas/validation/projects/project-1/runs').handler(req, {}, null, { id: 'project-1' })
    await router.resolve('GET', '/api/domains/special-gas/validation/projects/project-1/reports/latest').handler(req, {}, null, { id: 'project-1' })
    expect(reviewService.listReviewCases).toHaveBeenCalledWith('project-1')
    expect(runner.startRun).toHaveBeenCalledWith('project-1', { userId: 'reviewer-1' })
    expect(sent.map((item) => item.status)).toEqual([200, 200, 202, 200])
    const viewer = { auth: { user: { id: 'viewer-1', permissions: ['validation.read'] } } }
    await router.resolve('POST', '/api/domains/special-gas/validation/projects/project-1/runs').handler(viewer, {}, null, { id: 'project-1' })
    expect(sent.at(-1).status).toBe(403)
  })
})
