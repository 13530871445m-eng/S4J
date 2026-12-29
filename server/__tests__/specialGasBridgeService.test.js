import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { initializeAuthSchema } from '../auth/schema.js'
import { initializeValidationSchema } from '../validation/schema.js'
import { initializeSpecialGasSchema } from '../domains/specialGas/schema.js'
import { initializeSpecialGasValidationSchema } from '../domains/specialGas/validation/schema.js'
import { initializeSpecialGasReportsSchema } from '../domains/specialGas/reports/schema.js'
import { initializeAccidentCurationSchema } from '../services/workbench/accidentCurationSchema.js'
import { initializeSpecialGasBridgeSchema } from '../domains/specialGas/bridgeSchema.js'
import { createSpecialGasRepository } from '../domains/specialGas/repository.js'
import { createAccidentCurationRepository } from '../services/workbench/accidentCurationRepository.js'
import { createSpecialGasBridgeService } from '../domains/specialGas/application/bridgeService.js'
import { createSpecialGasReviewService } from '../domains/specialGas/validation/reviewService.js'

const databases = []
afterEach(() => { for (const db of databases.splice(0)) db.close() })

function setup() {
  const db = new DatabaseSync(':memory:')
  databases.push(db)
  initializeAuthSchema(db)
  initializeValidationSchema(db)
  initializeSpecialGasSchema(db)
  initializeSpecialGasValidationSchema(db)
  initializeSpecialGasReportsSchema(db)
  initializeAccidentCurationSchema(db)
  initializeSpecialGasBridgeSchema(db)
  db.exec(`
    CREATE TABLE IF NOT EXISTS risk_points (
      id TEXT PRIMARY KEY, name TEXT, risk_score REAL, payload TEXT NOT NULL, created_at TEXT, updated_at TEXT
    );
  `)
  const repository = createSpecialGasRepository(db, { now: () => '2026-07-14T00:00:00.000Z' })
  const accidentCuration = createAccidentCurationRepository(db)
  const riskPoints = []
  const accidents = [
    { id: '101', 事故名称: '氢气柜泄漏', 事故类型: '泄漏', 工艺设备: 'gas-cabinet-v1', 行业: '半导体', 直接原因: '接头泄漏' },
    { id: '102', 事故名称: '回填案例', 事故类型: '泄漏', _backfillSource: 'heuristic-gap' }
  ]
  const bridge = createSpecialGasBridgeService({
    repository,
    accidentCuration,
    saveRiskPoint: (point) => { riskPoints.push(point); return point },
    getAllAccidents: () => accidents,
    retrieve: async (_query, list, { limit }) => ({
      method: 'bm25+structured',
      items: list.slice(0, limit).map((item, index) => ({ id: item.id, name: item.事故名称, score: 1 - index * 0.1, accident: item }))
    })
  })
  const scenario = repository.createScenario({ scenarioKey: 'sih4-micro', payload: { materialId: 'hydrogen-v1', equipmentTemplateId: 'gas-cabinet-v1' } })
  const run = repository.createAnalysisRun({ scenarioId: scenario.id, status: 'running' })
  repository.updateAnalysisRun(run.id, {
    status: 'complete',
    result: {
      hazop: { deviations: [{ id: 'pressure-more', deviation: 'more pressure', sourceRef: 'nist', sourceLocator: 'table' }] },
      fmea: { rows: [{ id: 'gas-connection', failureMode: 'connection leak' }] },
      lopa: { status: 'complete', independenceViolations: [] }
    },
    resultHash: 'hash',
    completedAt: '2026-07-14T00:00:00.000Z'
  })
  return { db, repository, accidentCuration, bridge, run: repository.getAnalysisRun(run.id), riskPoints }
}

describe('special gas workbench bridge', () => {
  it('promotes HAZOP findings idempotently and allows measures without an accident id', async () => {
    const { bridge, run, accidentCuration } = setup()
    const first = await bridge.promoteRiskPoint(run.id, { findingKind: 'hazop', findingRef: 'pressure-more' })
    const second = await bridge.promoteRiskPoint(run.id, { findingKind: 'hazop', findingRef: 'pressure-more' })
    expect(first).toMatchObject({ created: true, idempotent: false })
    expect(second).toMatchObject({ created: false, idempotent: true })
    const measure = await bridge.promoteMeasure(run.id, { findingKind: 'hazop', findingRef: 'pressure-more' })
    expect(measure.created).toBe(true)
    expect(measure.measure.accidentId).toBeNull()
    expect(measure.measure.sourceDomain).toBe('special-gas')
    const listed = bridge.listMeasures({ domain: 'special-gas' })
    expect(listed.items).toHaveLength(1)
    expect(() => accidentCuration.updateMeasureById(measure.measure.id, { status: '已闭环' })).toThrow(/验证方式/)
    const closed = bridge.updateMeasure(measure.measure.id, { status: '已闭环', verifyMethod: '现场复查', measureType: '工程技术', content: measure.measure.content })
    expect(closed.status).toBe('已闭环')
  })

  it('returns related cases without heuristic backfill records', async () => {
    const { bridge, run } = setup()
    const related = await bridge.listRelatedCases(run.id, { limit: 5 })
    expect(related.items.length).toBeGreaterThanOrEqual(1)
    expect(related.items.every((item) => item.accidentId !== '102')).toBe(true)
    expect(related.excludedHeuristicBackfill).toBe(true)
  })

  it('exposes blind round differences without leaking reference answers', () => {
    const db = new DatabaseSync(':memory:')
    databases.push(db)
    initializeAuthSchema(db)
    initializeValidationSchema(db)
    initializeSpecialGasSchema(db)
    initializeSpecialGasValidationSchema(db)
    db.prepare("INSERT INTO users (id, username, display_name, password_hash, password_salt, password_params, role_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run('reviewer-1', 'reviewer', 'Reviewer', 'hash', 'salt', '{}', 'reviewer', 'now', 'now')
    db.prepare('INSERT INTO special_gas_validation_projects (id, status, handbook_hash, manifest_json, created_at) VALUES (?, ?, ?, ?, ?)').run('special-gas-cabinet-v1', 'draft', 'h', '{}', 'now')
    db.prepare('INSERT INTO special_gas_validation_cases (project_id, case_id, material_id, scenario_json, reference_json, selection_order) VALUES (?, ?, ?, ?, ?, ?)').run('special-gas-cabinet-v1', 'case-1', 'hydrogen-v1', '{"scenarioType":"micro-leak"}', '{"answer":"hidden"}', 1)
    db.prepare('INSERT INTO special_gas_annotation_rounds (id, project_id, round_key, status, handbook_hash, payload_json) VALUES (?, ?, ?, ?, ?, ?)').run('a', 'special-gas-cabinet-v1', 'round-a', 'complete', 'h', JSON.stringify([{ caseId: 'case-1', scenarioUsability: 'usable', reference: { answer: 'hidden' } }]))
    db.prepare('INSERT INTO special_gas_annotation_rounds (id, project_id, round_key, status, handbook_hash, payload_json) VALUES (?, ?, ?, ?, ?, ?)').run('b', 'special-gas-cabinet-v1', 'round-b', 'complete', 'h', JSON.stringify([{ caseId: 'case-1', scenarioUsability: 'unusable' }]))
    const packet = createSpecialGasReviewService({ db }).getReviewPacket('special-gas-cabinet-v1', 'case-1')
    expect(packet.roundA.scenarioUsability).toBe('usable')
    expect(packet.roundB.scenarioUsability).toBe('unusable')
    expect(packet.differences).toEqual([{ field: 'scenarioUsability', roundA: 'usable', roundB: 'unusable' }])
    expect(packet).not.toHaveProperty('reference')
    expect(packet).not.toHaveProperty('reference_json')
    expect(packet).not.toHaveProperty('algorithmOutput')
    expect(JSON.stringify(packet)).not.toContain('hidden')
  })
})
