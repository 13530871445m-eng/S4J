import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import { initializeAuthSchema } from '../auth/schema.js'
import { createUserRepository } from '../auth/userRepository.js'
import { createValidationService } from '../validation/service.js'
import { initializeValidationSchema } from '../validation/schema.js'

function candidatePool(caseId) {
  return {
    manifest: { queryId: caseId },
    artifact: {
      queryId: caseId,
      candidates: [{
        candidateId: `candidate-${caseId}`,
        accident: { id: `candidate-${caseId}`, 事故名称: `候选事故${caseId}`, 事故类型: '爆炸', 直接原因: '冷却失效' },
        sources: [{ name: 'sbert', rank: 1, score: 0.91 }],
        controlKinds: []
      }]
    }
  }
}

async function createFixture() {
  const db = new DatabaseSync(':memory:')
  initializeAuthSchema(db, { now: () => '2026-07-13T00:00:00.000Z' })
  initializeValidationSchema(db, { now: () => '2026-07-13T00:00:00.000Z' })
  const reviewer = await createUserRepository(db, { randomUUID: () => 'reviewer-1' }).createUser({
    username: 'reviewer1', displayName: '复核人员', password: 'Safe-Review-2026!', roleId: 'reviewer', mustChangePassword: false
  })
  db.prepare(`
    INSERT INTO validation_projects (
      id, version, status, dataset_signature, seed, handbook_hash,
      algorithm_version, feature_schema_version, thresholds_json,
      selection_manifest_json, created_at, updated_at
    ) VALUES ('project-1', 1, 'annotations-complete', 'dataset-hash', 20260713,
      'handbook-hash', 'algorithm-v1', 'features-v1', '{}', '{}', ?, ?)
  `).run('2026-07-13T00:00:00.000Z', '2026-07-13T00:00:00.000Z')
  for (const round of ['a', 'b']) {
    db.prepare(`
      INSERT INTO annotation_rounds (
        id, project_id, round_key, status, file_hash, handbook_hash,
        annotation_source, imported_at, created_at
      ) VALUES (?, 'project-1', ?, 'complete', ?, 'handbook-hash', 'ai', ?, ?)
    `).run(`round-${round}`, round, `hash-${round}`, '2026-07-13T01:00:00.000Z', '2026-07-13T01:00:00.000Z')
  }
  for (let index = 1; index <= 24; index += 1) {
    const caseId = `case-${index}`
    const accident = { id: caseId, 事故名称: `查询事故${index}`, 事故类型: index % 2 ? '火灾' : '爆炸', 直接原因: '冷却失效' }
    db.prepare(`
      INSERT INTO validation_cases (
        project_id, case_id, accident_id, duplicate_group, difficulty,
        partition_name, raw_json, candidate_pool_json, status,
        selection_order, created_at
      ) VALUES ('project-1', ?, ?, ?, ?, ?, ?, ?, 'annotations-complete', ?, ?)
    `).run(
      caseId,
      caseId,
      `group-${index}`,
      index <= 5 ? 'difficult' : 'regular',
      index <= 8 ? 'calibration' : 'test',
      JSON.stringify(accident),
      JSON.stringify(candidatePool(caseId)),
      index,
      '2026-07-13T00:00:00.000Z'
    )
    for (const round of ['a', 'b']) {
      db.prepare(`
        INSERT INTO annotation_case_metadata (
          project_id, round_key, case_id, information_sufficient, insufficiency_reason, created_at
        ) VALUES ('project-1', ?, ?, 1, '', ?)
      `).run(round, caseId, '2026-07-13T01:00:00.000Z')
      db.prepare(`
        INSERT INTO retrieval_judgments (
          project_id, round_key, case_id, candidate_id, relevance_grade,
          reason, evidence_json, certainty, created_at
        ) VALUES ('project-1', ?, ?, ?, ?, ?, ?, 'normal', ?)
      `).run(
        round,
        caseId,
        `candidate-${caseId}`,
        round === 'b' && index === 1 ? 1 : 3,
        round === 'a' ? '第一轮理由' : '第二轮理由',
        JSON.stringify([{ record: 'candidate', sourceField: '事故名称', quote: `候选事故${caseId}`, exactValue: `候选事故${caseId}` }]),
        '2026-07-13T01:00:00.000Z'
      )
    }
  }
  const service = createValidationService(db, {
    randomUUID: () => 'decision-1',
    now: () => '2026-07-13T02:00:00.000Z',
    minimumReview: 24
  })
  return { db, reviewer, service }
}

describe('validation database service', () => {
  it('rebuilds deterministic review cases and withholds algorithm metadata before review', async () => {
    const { db, service } = await createFixture()
    try {
      expect(service.listProjects()).toEqual([expect.objectContaining({
        id: 'project-1', status: 'annotations-complete', caseCount: 24, completedRoundCount: 2, reviewCount: 0
      })])
      const cases = service.listReviewCases('project-1')
      expect(cases).toHaveLength(24)
      expect(cases.find((item) => item.caseId === 'case-1')).toMatchObject({ selectionReason: 'dispute', reviewed: false })

      const packet = service.getReviewPacket('project-1', 'case-1', { includeAlgorithm: false })
      expect(packet).toMatchObject({
        caseId: 'case-1',
        rawCase: { 事故名称: '查询事故1' },
        roundA: { retrievalJudgments: [{ candidateId: 'candidate-case-1', grade: 3 }] },
        roundB: { retrievalJudgments: [{ candidateId: 'candidate-case-1', grade: 1 }] }
      })
      expect(packet.differences.map((item) => item.type)).toContain('retrieval-grade')
      expect(JSON.stringify(packet.candidateRecords)).not.toMatch(/score|rank|source|sbert/i)
      expect(packet).not.toHaveProperty('algorithmComparison')
    } finally {
      db.close()
    }
  })

  it('stores an immutable user decision and reveals comparison metadata only afterward', async () => {
    const { db, reviewer, service } = await createFixture()
    try {
      const decision = service.saveReviewDecision('project-1', 'case-1', {
        reviewerId: reviewer.id,
        decision: 'accept-a',
        rationale: '第一轮证据更完整。',
        mergedAnnotation: null
      })
      expect(decision).toMatchObject({ id: 'decision-1', caseId: 'case-1', reviewerId: reviewer.id, decision: 'accept-a' })
      expect(service.hasReviewDecision('project-1', 'case-1')).toBe(true)
      expect(() => service.saveReviewDecision('project-1', 'case-1', {
        reviewerId: reviewer.id, decision: 'accept-b', rationale: '尝试覆盖。'
      })).toThrow(/immutable|不可变/i)

      const packet = service.getReviewPacket('project-1', 'case-1', { includeAlgorithm: true })
      expect(packet.algorithmComparison.rankedCandidates[0]).toMatchObject({
        candidateId: 'candidate-case-1', sources: [{ name: 'sbert', rank: 1, score: 0.91 }]
      })
    } finally {
      db.close()
    }
  })
})
