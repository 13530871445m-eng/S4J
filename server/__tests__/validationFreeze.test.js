import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'

import { initializeAuthSchema } from '../auth/schema.js'
import { freezeValidationDataset } from '../validation/freeze.js'
import { initializeValidationSchema } from '../validation/schema.js'
import { createValidationService } from '../validation/service.js'

const NOW = '2026-07-13T12:00:00.000Z'
const PROJECT_ID = 'retrieval-trace-test'
const DATASET_SIGNATURE = 'dataset-signature-20260713'
const roots = []
const databases = []

afterEach(() => {
  for (const db of databases.splice(0)) db.close()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function insertUser(db) {
  db.prepare(`
    INSERT INTO users (
      id, username, display_name, password_hash, password_salt, password_params,
      role_id, is_active, failed_attempts, must_change_password, created_at, updated_at
    ) VALUES ('reviewer-1', 'reviewer1', '复核人员', 'hash', 'salt', '{}',
      'reviewer', 1, 0, 0, ?, ?)
  `).run(NOW, NOW)
}

function insertCaseRows(db) {
  const insertCase = db.prepare(`
    INSERT INTO validation_cases (
      project_id, case_id, accident_id, duplicate_group, difficulty, partition_name,
      raw_json, candidate_pool_json, status, selection_order, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'annotations-complete', ?, ?)
  `)
  for (let index = 1; index <= 120; index += 1) {
    const caseId = `case-${index}`
    const raw = {
      id: caseId,
      事故名称: `验证事故 ${index}`,
      事故类型: index % 2 ? '爆炸' : '泄漏',
      直接原因: `设备失效 ${index}`,
      间接原因: `管理缺陷 ${index}`
    }
    const candidateId = `candidate-${index}`
    const candidatePool = {
      manifest: {
        queryId: caseId,
        datasetSignature: DATASET_SIGNATURE,
        algorithmVersion: 'retrieval-v1'
      },
      artifact: {
        candidates: [{ candidateId, accident: { id: candidateId, 事故名称: `候选事故 ${index}`, 事故类型: raw.事故类型 } }]
      }
    }
    insertCase.run(
      PROJECT_ID,
      caseId,
      caseId,
      `duplicate-${index}`,
      index <= 24 ? 'difficult' : 'regular',
      index <= 40 ? 'calibration' : 'test',
      JSON.stringify(raw),
      JSON.stringify(candidatePool),
      index,
      NOW
    )
  }
}

function insertRoundsAndAnnotations(db) {
  const insertRound = db.prepare(`
    INSERT INTO annotation_rounds (
      id, project_id, round_key, status, file_hash, handbook_hash,
      annotation_source, imported_at, created_at
    ) VALUES (?, ?, ?, 'complete', ?, 'handbook-hash', 'ai', ?, ?)
  `)
  const insertMetadata = db.prepare(`
    INSERT INTO annotation_case_metadata (
      project_id, round_key, case_id, information_sufficient, insufficiency_reason, created_at
    ) VALUES (?, ?, ?, 1, '', ?)
  `)
  const insertJudgment = db.prepare(`
    INSERT INTO retrieval_judgments (
      project_id, round_key, case_id, candidate_id, relevance_grade, reason,
      evidence_json, certainty, uncertainty_reason, created_at
    ) VALUES (?, ?, ?, ?, 3, '设备与事故类型一致', ?, 'normal', '', ?)
  `)
  const insertNode = db.prepare(`
    INSERT INTO trace_nodes (
      id, project_id, round_key, case_id, node_key, node_type, level_id,
      label, reason, evidence_json, uncertainty_reason, created_at
    ) VALUES (?, ?, ?, ?, 'n1', 'direct_cause', '5', ?, '原文直接原因', ?, '', ?)
  `)

  for (const round of ['a', 'b']) {
    insertRound.run(`${PROJECT_ID}:${round}`, PROJECT_ID, round, `round-${round}-hash`, NOW, NOW)
    for (let index = 1; index <= 120; index += 1) {
      const caseId = `case-${index}`
      insertMetadata.run(PROJECT_ID, round, caseId, NOW)
      insertJudgment.run(
        PROJECT_ID,
        round,
        caseId,
        `candidate-${index}`,
        JSON.stringify([{ field: '事故类型', quote: index % 2 ? '爆炸' : '泄漏' }]),
        NOW
      )
      insertNode.run(
        `${PROJECT_ID}:${round}:${caseId}:n1`,
        PROJECT_ID,
        round,
        caseId,
        `设备失效 ${index}`,
        JSON.stringify([{ field: '直接原因', quote: `设备失效 ${index}` }]),
        NOW
      )
    }
  }
}

function insertRequiredReviews(db) {
  const requiredCases = createValidationService(db, { minimumReview: 24, seed: 20260713 }).listReviewCases(PROJECT_ID)
  const insert = db.prepare(`
    INSERT INTO review_decisions (
      id, project_id, case_id, reviewer_id, decision, rationale, decision_json, created_at
    ) VALUES (?, ?, ?, 'reviewer-1', 'accept-a', '第一轮与原始证据一致。', '{}', ?)
  `)
  for (const item of requiredCases) insert.run(`decision:${item.caseId}`, PROJECT_ID, item.caseId, NOW)
  return requiredCases.map((item) => item.caseId)
}

function createFixture() {
  const db = new DatabaseSync(':memory:')
  databases.push(db)
  initializeAuthSchema(db, { now: () => NOW })
  initializeValidationSchema(db, { now: () => NOW })
  insertUser(db)
  db.prepare(`
    INSERT INTO validation_projects (
      id, version, status, dataset_signature, seed, handbook_hash,
      algorithm_version, feature_schema_version, thresholds_json,
      selection_manifest_json, created_at, updated_at
    ) VALUES (?, 1, 'annotations-complete', ?, 20260713, 'handbook-hash',
      'retrieval-v1', 'features-v1', '{}', ?, ?, ?)
  `).run(PROJECT_ID, DATASET_SIGNATURE, JSON.stringify({
    projectId: PROJECT_ID,
    total: 120,
    calibration: 40,
    test: 80,
    datasetSignature: DATASET_SIGNATURE
  }), NOW, NOW)
  insertCaseRows(db)
  insertRoundsAndAnnotations(db)
  const reviewCaseIds = insertRequiredReviews(db)
  const root = mkdtempSync(path.join(tmpdir(), 's4j-validation-freeze-'))
  roots.push(root)
  return { db, root, outputDirectory: path.join(root, 'snapshot'), reviewCaseIds }
}

function expectGateFailure(mutate, pattern) {
  const fixture = createFixture()
  mutate(fixture)
  expect(() => freezeValidationDataset(fixture.db, PROJECT_ID, fixture.outputDirectory, { now: () => NOW }))
    .toThrow(pattern)
  expect(existsSync(fixture.outputDirectory)).toBe(false)
}

describe('validation dataset freeze gate', () => {
  it('writes a canonical immutable five-file snapshot with hashes when every gate passes', () => {
    const { db, outputDirectory } = createFixture()
    const result = freezeValidationDataset(db, PROJECT_ID, outputDirectory, { now: () => NOW })

    expect(result).toMatchObject({ projectId: PROJECT_ID, caseCount: 120, reviewCount: 24 })
    expect(Object.keys(result.manifest.files).sort()).toEqual([
      'cases.jsonl',
      'retrieval-judgments.jsonl',
      'review-decisions.jsonl',
      'trace-annotations.jsonl'
    ])
    for (const filename of ['manifest.json', ...Object.keys(result.manifest.files)]) {
      const bytes = readFileSync(path.join(outputDirectory, filename))
      expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf])
    }
    expect(readFileSync(path.join(outputDirectory, 'cases.jsonl'), 'utf8').trim().split('\n')).toHaveLength(120)
    expect(db.prepare('SELECT status, frozen_at FROM validation_projects WHERE id = ?').get(PROJECT_ID))
      .toMatchObject({ status: 'frozen', frozen_at: NOW })
  })

  it('rejects fewer than 120 completed cases', () => {
    expectGateFailure(({ db }) => db.prepare('DELETE FROM validation_cases WHERE case_id = ?').run('case-120'), /exactly 120/i)
  })

  it('rejects an incomplete annotation round', () => {
    expectGateFailure(({ db }) => db.prepare("UPDATE annotation_rounds SET status = 'draft' WHERE round_key = 'b'").run(), /two complete annotation rounds/i)
  })

  it('rejects every newly detected dispute or low-certainty case without a user decision', () => {
    expectGateFailure(({ db, reviewCaseIds }) => {
      const unresolved = Array.from({ length: 120 }, (_, index) => `case-${index + 1}`).find((caseId) => !reviewCaseIds.includes(caseId))
      db.prepare("UPDATE retrieval_judgments SET relevance_grade = 0 WHERE project_id = ? AND round_key = 'b' AND case_id = ?")
        .run(PROJECT_ID, unresolved)
    }, /unresolved review cases/i)
  })

  it('rejects user review coverage below 24 cases', () => {
    expectGateFailure(({ db, reviewCaseIds }) => db.prepare('DELETE FROM review_decisions WHERE project_id = ? AND case_id = ?')
      .run(PROJECT_ID, reviewCaseIds[0]), /at least 24/i)
  })

  it('rejects missing evidence on a relevant retrieval judgment', () => {
    expectGateFailure(({ db, reviewCaseIds }) => db.prepare("UPDATE retrieval_judgments SET evidence_json = '[]' WHERE project_id = ? AND round_key = 'a' AND case_id = ?")
      .run(PROJECT_ID, reviewCaseIds[0]), /missing required evidence/i)
  })

  it('rejects a missing calibration/test partition', () => {
    expectGateFailure(({ db }) => db.prepare("UPDATE validation_cases SET partition_name = '' WHERE project_id = ? AND case_id = 'case-1'")
      .run(PROJECT_ID), /partition/i)
  })

  it('rejects a candidate artifact whose dataset signature differs from the project', () => {
    expectGateFailure(({ db }) => {
      const row = db.prepare("SELECT candidate_pool_json FROM validation_cases WHERE project_id = ? AND case_id = 'case-1'").get(PROJECT_ID)
      const pool = JSON.parse(row.candidate_pool_json)
      pool.manifest.datasetSignature = 'different-dataset'
      db.prepare("UPDATE validation_cases SET candidate_pool_json = ? WHERE project_id = ? AND case_id = 'case-1'")
        .run(JSON.stringify(pool), PROJECT_ID)
    }, /dataset signature mismatch/i)
  })
})
