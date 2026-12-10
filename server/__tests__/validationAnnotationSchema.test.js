import { describe, expect, it } from 'vitest'

import {
  validateAnnotationRound,
  validateRetrievalJudgment,
  validateTraceGraph
} from '../validation/annotationSchema.js'
import { buildBlindPacket, buildBlindPacketBundle } from '../validation/blindPacket.js'

const queryFields = {
  事故名称: '反应釜超压爆炸',
  工艺设备: '反应釜',
  直接原因: '冷却水中断导致温度和压力持续上升',
  间接原因: '异常工况处置培训不到位'
}
const candidateFields = {
  事故名称: '聚合釜超温爆炸',
  工艺设备: '聚合反应釜',
  直接原因: '冷却失效后物料暴聚并引发超压爆炸',
  间接原因: '联锁维护与异常处置培训不足'
}

function evidence(record, sourceField, quote) {
  return { record, sourceField, quote, exactValue: quote }
}

function validNode(overrides = {}) {
  return {
    id: 'n-1',
    nodeType: 'direct_cause',
    levelId: 1,
    label: '冷却水中断',
    reason: '原文将冷却水中断描述为事故直接触发因素。',
    evidence: [evidence('query', '直接原因', '冷却水中断导致温度和压力持续上升')],
    lowCertainty: false,
    uncertaintyReason: '',
    ...overrides
  }
}

describe('validation annotation schemas and blindness', () => {
  it('accepts evidence-bound retrieval judgments and rejects invalid grades, reasons, or evidence', () => {
    const valid = {
      candidateId: 'C001',
      grade: 3,
      reason: '事故机制、设备和冷却失效原因均高度相似。',
      evidence: [
        evidence('query', '直接原因', '冷却水中断导致温度和压力持续上升'),
        evidence('candidate', '直接原因', '冷却失效后物料暴聚并引发超压爆炸')
      ],
      lowCertainty: false,
      uncertaintyReason: ''
    }
    expect(validateRetrievalJudgment(valid, { queryFields, candidateFields })).toEqual(valid)
    expect(() => validateRetrievalJudgment({ ...valid, grade: 4 }, { queryFields, candidateFields })).toThrow(/grade/)
    expect(() => validateRetrievalJudgment({ ...valid, reason: '' }, { queryFields, candidateFields })).toThrow(/reason/)
    expect(() => validateRetrievalJudgment({ ...valid, evidence: [] }, { queryFields, candidateFields })).toThrow(/evidence/)
    expect(() => validateRetrievalJudgment({ ...valid, evidence: [evidence('candidate', '直接原因', '不存在的原文')] }, { queryFields, candidateFields })).toThrow(/quote/)
  })

  it('validates seven node types, six AcciMap levels, evidence, and edge references', () => {
    const graph = {
      nodes: [
        validNode(),
        validNode({
          id: 'n-2',
          nodeType: 'event',
          levelId: 2,
          label: '反应釜爆炸',
          reason: '事故名称明确描述爆炸事件。',
          evidence: [evidence('query', '事故名称', '反应釜超压爆炸')]
        })
      ],
      edges: [{
        id: 'e-1',
        sourceNodeId: 'n-1',
        targetNodeId: 'n-2',
        relationType: 'causes',
        reason: '直接原因导致事故事件。',
        evidence: [evidence('query', '直接原因', '冷却水中断导致温度和压力持续上升')],
        requiresReview: false
      }]
    }
    expect(validateTraceGraph(graph, { queryFields })).toEqual(graph)
    expect(() => validateTraceGraph({ ...graph, nodes: [validNode({ nodeType: 'recommendation' })] }, { queryFields })).toThrow(/nodeType/)
    expect(() => validateTraceGraph({ ...graph, nodes: [validNode({ levelId: 7 })] }, { queryFields })).toThrow(/levelId/)
    expect(() => validateTraceGraph({ ...graph, edges: [{ ...graph.edges[0], targetNodeId: 'missing' }] }, { queryFields })).toThrow(/targetNodeId/)
    expect(() => validateTraceGraph({ ...graph, nodes: [validNode({ reason: '' })], edges: [] }, { queryFields })).toThrow(/reason/)
  })

  it('rejects unknown algorithm-answer fields anywhere in an annotation round', () => {
    const round = {
      projectId: 'retrieval-trace-2026-01',
      caseId: 'case-1',
      round: 'a',
      informationSufficient: true,
      insufficiencyReason: '',
      retrievalJudgments: [],
      trace: { nodes: [validNode()], edges: [] }
    }
    expect(validateAnnotationRound(round, { queryFields, candidatesById: {} })).toEqual(round)
    expect(() => validateAnnotationRound({ ...round, modelScore: 0.9 }, { queryFields, candidatesById: {} })).toThrow(/modelScore/)
    expect(() => validateAnnotationRound({ ...round, trace: { nodes: [{ ...validNode(), rank: 1 }], edges: [] } }, { queryFields, candidatesById: {} })).toThrow(/rank/)
  })

  it('exports deterministic round-specific blind packets without algorithm or other-round leakage', () => {
    const caseRecord = {
      projectId: 'retrieval-trace-2026-01',
      caseId: 'case-1',
      accident: { id: 1, ...queryFields, difficultyScore: 4, algorithmOutput: { nodes: [] } }
    }
    const candidates = [
      { id: 2, accident: { id: 2, ...candidateFields }, score: 0.99, rank: 1, candidateSource: 'sbert' },
      { id: 3, accident: { id: 3, 事故名称: '储罐泄漏', 工艺设备: '储罐', 直接原因: '阀门破裂' }, score: 0.4, rank: 8 },
      { id: 4, accident: { id: 4, 事故名称: '动火火灾', 工艺设备: '管道', 直接原因: '未隔离动火' }, score: 0.2, rank: 15 }
    ]
    const roundA = buildBlindPacket(caseRecord, candidates, { round: 'a' })
    const roundB = buildBlindPacket(caseRecord, candidates, { round: 'b' })
    const serialized = JSON.stringify([roundA, roundB])

    expect(serialized).not.toMatch(/similarity|score|rank|model|algorithmOutput|candidateSource|roundA|roundB/i)
    expect(roundA.query.fields).toMatchObject(queryFields)
    expect(roundA.candidates).toHaveLength(3)
    expect(roundA.candidates.every((item) => /^C\d{3}$/.test(item.candidateId))).toBe(true)
    expect(roundA.candidates.map((item) => item.fields)).not.toEqual(roundB.candidates.map((item) => item.fields))
    expect(buildBlindPacket(caseRecord, candidates, { round: 'a' })).toEqual(roundA)
  })

  it('keeps the anonymous-to-real candidate map outside the blind packet', () => {
    const caseRecord = {
      projectId: 'retrieval-trace-2026-01',
      caseId: 'case-1',
      accident: { id: 1, ...queryFields }
    }
    const candidates = [
      { candidateId: 'real-2', accident: { id: 'real-2', ...candidateFields }, sources: [{ name: 'sbert', rank: 1, score: 0.9 }] },
      { candidateId: 'real-3', accident: { id: 'real-3', 事故名称: '储罐泄漏', 工艺设备: '储罐', 直接原因: '阀门破裂' } }
    ]

    const bundle = buildBlindPacketBundle(caseRecord, candidates, { round: 'a' })

    expect(bundle.packet).toEqual(buildBlindPacket(caseRecord, candidates, { round: 'a' }))
    expect(Object.keys(bundle.candidateMap)).toEqual(['C001', 'C002'])
    expect(Object.values(bundle.candidateMap).sort()).toEqual(['real-2', 'real-3'])
    expect(JSON.stringify(bundle.packet)).not.toMatch(/real-2|real-3|sbert|score|rank/i)
  })
})
