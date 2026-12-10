import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import { initializeAuthSchema } from '../auth/schema.js'
import { buildBlindPacketBundle } from '../validation/blindPacket.js'
import { findDisputes, selectReviewCases } from '../validation/disputes.js'
import { importAnnotationRound } from '../validation/annotationRepository.js'
import { initializeValidationSchema } from '../validation/schema.js'

const queryFields = {
  事故名称: '反应釜超压爆炸',
  直接原因: '冷却水中断导致温度压力持续上升',
  间接原因: '异常工况处置培训不到位'
}
const candidates = [
  { candidateId: 'real-1', accident: { id: 'real-1', 事故名称: '聚合釜爆炸', 直接原因: '冷却失效导致暴聚' } },
  { candidateId: 'real-2', accident: { id: 'real-2', 事故名称: '储罐泄漏', 直接原因: '阀门破裂' } }
]

function evidence(record, sourceField, quote) {
  return [{ record, sourceField, quote, exactValue: quote }]
}

function createDb(projectId = 'project-1') {
  const db = new DatabaseSync(':memory:')
  initializeAuthSchema(db, { now: () => '2026-07-13T00:00:00.000Z' })
  initializeValidationSchema(db, { now: () => '2026-07-13T00:00:00.000Z' })
  db.prepare(`
    INSERT INTO validation_projects (
      id, version, status, dataset_signature, seed, handbook_hash,
      algorithm_version, feature_schema_version, thresholds_json,
      selection_manifest_json, created_at, updated_at
    ) VALUES (?, 1, 'candidate-ready', 'dataset-hash', 20260713, 'handbook-hash',
      'algorithm-v1', 'features-v1', '{}', '{}', ?, ?)
  `).run(projectId, '2026-07-13T00:00:00.000Z', '2026-07-13T00:00:00.000Z')
  db.prepare(`
    INSERT INTO validation_cases (
      project_id, case_id, accident_id, duplicate_group, difficulty,
      partition_name, raw_json, candidate_pool_json, status,
      selection_order, created_at
    ) VALUES (?, 'case-1', 'case-1', 'group-1', 'difficult', 'calibration', ?, ?, 'candidate-ready', 1, ?)
  `).run(
    projectId,
    JSON.stringify({ id: 'case-1', ...queryFields }),
    JSON.stringify({ manifest: {}, artifact: { queryId: 'case-1', candidates } }),
    '2026-07-13T00:00:00.000Z'
  )
  return db
}

function annotationLine(projectId = 'project-1', round = 'a') {
  const bundle = buildBlindPacketBundle({
    projectId,
    caseId: 'case-1',
    accident: { id: 'case-1', ...queryFields }
  }, candidates, { round })
  return JSON.stringify({
    projectId,
    caseId: 'case-1',
    round,
    informationSufficient: true,
    insufficiencyReason: '',
    retrievalJudgments: bundle.packet.candidates.map((candidate, index) => ({
      candidateId: candidate.candidateId,
      grade: index === 0 ? 3 : 0,
      reason: index === 0 ? '事故机制具有明显相似性。' : '事故机制没有实质关联。',
      evidence: evidence('candidate', '事故名称', candidate.fields.事故名称),
      lowCertainty: index === 0,
      uncertaintyReason: index === 0 ? '候选原因字段较短，相关度边界不清。' : ''
    })),
    trace: {
      nodes: [{
        id: 'n-1',
        nodeType: 'direct_cause',
        levelId: 1,
        label: '冷却水中断',
        reason: '原文明确列为直接原因。',
        evidence: evidence('query', '直接原因', queryFields.直接原因),
        lowCertainty: false,
        uncertaintyReason: ''
      }],
      edges: []
    }
  }) + '\n'
}

describe('validation annotation import and disputes', () => {
  it('imports a complete round with real candidate IDs and keeps completed rounds immutable', () => {
    const db = createDb()
    try {
      const jsonl = annotationLine()
      const imported = importAnnotationRound(db, 'project-1', 'a', jsonl, { now: () => '2026-07-13T01:00:00.000Z' })
      const same = importAnnotationRound(db, 'project-1', 'a', jsonl, { now: () => '2026-07-13T02:00:00.000Z' })

      expect(imported).toMatchObject({ imported: true, idempotent: false, caseCount: 1, judgmentCount: 2, nodeCount: 1 })
      expect(same).toMatchObject({ imported: false, idempotent: true, fileHash: imported.fileHash })
      expect(db.prepare('SELECT candidate_id FROM retrieval_judgments ORDER BY candidate_id').all().map((row) => row.candidate_id)).toEqual(['real-1', 'real-2'])
      expect(db.prepare(`
        SELECT information_sufficient, insufficiency_reason
        FROM annotation_case_metadata
        WHERE project_id = 'project-1' AND round_key = 'a' AND case_id = 'case-1'
      `).get()).toEqual({ information_sufficient: 1, insufficiency_reason: '' })
      expect(db.prepare(`
        SELECT certainty, uncertainty_reason FROM retrieval_judgments
        WHERE project_id = 'project-1' AND round_key = 'a' AND certainty = 'low'
      `).get()).toEqual({ certainty: 'low', uncertainty_reason: '候选原因字段较短，相关度边界不清。' })
      expect(() => importAnnotationRound(db, 'project-1', 'a', jsonl.replace('明显相似性', '高度相似性'))).toThrow(/immutable|不可变|new project version/i)
    } finally {
      db.close()
    }
  })

  it('rejects unknown query IDs and incomplete candidate judgments', () => {
    const db = createDb()
    try {
      const unknown = annotationLine().replaceAll('case-1', 'unknown-case')
      expect(() => importAnnotationRound(db, 'project-1', 'a', unknown)).toThrow(/unknown-case|query|case/i)
      const parsed = JSON.parse(annotationLine())
      parsed.retrievalJudgments.pop()
      expect(() => importAnnotationRound(db, 'project-1', 'a', `${JSON.stringify(parsed)}\n`)).toThrow(/candidate|judgment|complete/i)
    } finally {
      db.close()
    }
  })

  it('detects retrieval, node, level, edge, evidence, and low-certainty disputes', () => {
    const roundA = [{
      caseId: 'case-1',
      informationSufficient: true,
      retrievalJudgments: [
        { candidateId: 'real-1', grade: 3, evidence: evidence('candidate', '事故名称', '聚合釜爆炸'), lowCertainty: false },
        { candidateId: 'real-2', grade: 1, evidence: evidence('candidate', '事故名称', '储罐泄漏'), lowCertainty: false }
      ],
      trace: {
        nodes: [
          { id: 'a-1', nodeType: 'direct_cause', levelId: 1, label: '冷却水中断', evidence: evidence('query', '直接原因', queryFields.直接原因), lowCertainty: false },
          { id: 'a-2', nodeType: 'management_cause', levelId: 3, label: '培训不到位', evidence: evidence('query', '间接原因', queryFields.间接原因), lowCertainty: false },
          { id: 'a-3', nodeType: 'organization_cause', levelId: 5, label: '安全投入不足', evidence: evidence('query', '间接原因', queryFields.间接原因), lowCertainty: false }
        ],
        edges: [{ sourceNodeId: 'a-1', targetNodeId: 'a-2', relationType: 'causes', evidence: evidence('query', '直接原因', queryFields.直接原因) }]
      }
    }]
    const roundB = [{
      caseId: 'case-1',
      informationSufficient: true,
      retrievalJudgments: [
        { candidateId: 'real-1', grade: 1, evidence: evidence('candidate', '事故名称', '聚合釜爆炸'), lowCertainty: false },
        { candidateId: 'real-2', grade: 1, evidence: evidence('candidate', '直接原因', '阀门破裂'), lowCertainty: false }
      ],
      trace: {
        nodes: [
          { id: 'b-1', nodeType: 'direct_cause', levelId: 2, label: '冷却水中断', evidence: evidence('query', '直接原因', queryFields.直接原因), lowCertainty: false },
          { id: 'b-2', nodeType: 'management_cause', levelId: 3, label: '培训不到位', evidence: evidence('query', '间接原因', '培训不到位'), lowCertainty: false },
          { id: 'b-4', nodeType: 'condition', levelId: 1, label: '温度升高', evidence: evidence('query', '直接原因', queryFields.直接原因), lowCertainty: true, uncertaintyReason: '原文边界不清晰' }
        ],
        edges: [{ sourceNodeId: 'b-2', targetNodeId: 'b-1', relationType: 'causes', evidence: evidence('query', '直接原因', queryFields.直接原因) }]
      }
    }]

    const disputes = findDisputes(roundA, roundB)
    const types = disputes[0].reasons.map((reason) => reason.type)

    expect(disputes).toHaveLength(1)
    expect(types).toEqual(expect.arrayContaining([
      'retrieval-grade',
      'node-missing',
      'level-disagreement',
      'reversed-edge',
      'evidence-disagreement',
      'low-certainty'
    ]))
  })

  it('selects every dispute and deterministic samples to at least the review minimum', () => {
    const cases = Array.from({ length: 30 }, (_, index) => ({ caseId: `case-${index + 1}` }))
    const disputes = [
      { caseId: 'case-2', reasons: [{ type: 'retrieval-grade' }] },
      { caseId: 'case-29', reasons: [{ type: 'low-certainty' }] }
    ]
    const first = selectReviewCases(cases, disputes, { minimum: 24, seed: 20260713 })
    const second = selectReviewCases([...cases].reverse(), disputes, { minimum: 24, seed: 20260713 })

    expect(first).toHaveLength(24)
    expect(second).toEqual(first)
    expect(first.map((item) => item.caseId)).toEqual(expect.arrayContaining(['case-2', 'case-29']))
    expect(first.filter((item) => item.selectionReason === 'dispute')).toHaveLength(2)

    const manyDisputes = cases.slice(0, 26).map((item) => ({ caseId: item.caseId, reasons: [{ type: 'node-missing' }] }))
    expect(selectReviewCases(cases, manyDisputes, { minimum: 24 })).toHaveLength(26)
  })
})
