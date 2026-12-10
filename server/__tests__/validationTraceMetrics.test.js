import { describe, expect, it } from 'vitest'

import { characterBigramDice, normalizeForTraceMatch } from '../validation/metrics/textMatch.js'
import { matchTraceNodes, summarizeTraceMetrics } from '../validation/metrics/trace.js'

const sourceFields = {
  事故名称: '反应釜超压爆炸',
  直接原因: '冷却水中断导致反应温度和压力持续上升',
  间接原因: '异常工况处置培训不到位'
}

function evidence(sourceField, quote) {
  return [{ sourceField, quote }]
}

describe('validation trace metrics', () => {
  it('normalizes punctuation/whitespace and calculates deterministic character-bigram Dice similarity', () => {
    expect(normalizeForTraceMatch(' 冷却水，中断！ ')).toBe('冷却水中断')
    expect(characterBigramDice('冷却水中断', '冷却水中断')).toBe(1)
    expect(characterBigramDice('冷却水中断', '冷却，水中断')).toBe(1)
    expect(characterBigramDice('冷却水中断', '培训不到位')).toBeLessThan(0.75)
  })

  it('prefers exact evidence, allows same-type text matches, and enforces greedy one-to-one matching', () => {
    const reference = [
      { id: 'r-1', nodeType: 'direct_cause', levelId: 1, label: '冷却水中断', evidence: evidence('直接原因', sourceFields.直接原因) },
      { id: 'r-2', nodeType: 'management_cause', levelId: 3, label: '异常工况处置培训不到位', evidence: evidence('间接原因', sourceFields.间接原因) }
    ]
    const predicted = [
      { id: 'p-1', nodeType: 'direct_cause', levelId: 1, label: '冷却系统失效', evidence: evidence('直接原因', sourceFields.直接原因) },
      { id: 'p-2', nodeType: 'management_cause', levelId: 4, label: '异常工况处置，培训不到位', evidence: evidence('间接原因', '培训不到位') },
      { id: 'p-3', nodeType: 'direct_cause', levelId: 1, label: '冷却水中断', evidence: evidence('直接原因', sourceFields.直接原因) }
    ]

    const result = matchTraceNodes(predicted, reference)

    expect(result.matches).toHaveLength(2)
    expect(result.matches.find((item) => item.predictedId === 'p-1')).toMatchObject({ referenceId: 'r-1', method: 'exact-evidence' })
    expect(result.matches.find((item) => item.predictedId === 'p-2')).toMatchObject({ referenceId: 'r-2', method: 'text-dice' })
    expect(result.unmatchedPredictedIds).toEqual(['p-3'])

    const wrongType = matchTraceNodes([
      { ...predicted[0], id: 'wrong', nodeType: 'condition' }
    ], [reference[0]])
    expect(wrongType.matches).toHaveLength(0)
  })

  it('summarizes cause, level, edge, top-k, and evidence metrics without hiding unsupported predictions', () => {
    const reference = {
      nodes: [
        { id: 'r-1', nodeType: 'direct_cause', levelId: 1, label: '冷却水中断', evidence: evidence('直接原因', sourceFields.直接原因) },
        { id: 'r-2', nodeType: 'management_cause', levelId: 3, label: '异常工况处置培训不到位', evidence: evidence('间接原因', sourceFields.间接原因) },
        { id: 'r-event', nodeType: 'event', levelId: 1, label: '反应釜超压爆炸', evidence: evidence('事故名称', sourceFields.事故名称) }
      ],
      edges: [{ id: 're-1', sourceNodeId: 'r-1', targetNodeId: 'r-event', relationType: 'causes' }]
    }
    const predicted = {
      nodes: [
        { id: 'p-1', nodeType: 'direct_cause', levelId: 1, label: '冷却系统失效', evidence: evidence('直接原因', sourceFields.直接原因) },
        { id: 'p-2', nodeType: 'management_cause', levelId: 4, label: '异常工况处置培训不到位', evidence: evidence('间接原因', sourceFields.间接原因) },
        { id: 'p-3', nodeType: 'direct_cause', levelId: 1, label: '冷却水中断', evidence: evidence('直接原因', sourceFields.直接原因) },
        { id: 'p-4', nodeType: 'recommendation', levelId: 3, label: '加强培训', evidence: [] },
        { id: 'p-5', nodeType: 'condition', levelId: 2, label: '推测存在设备老化', evidence: evidence('直接原因', '原文不存在') },
        { id: 'p-event', nodeType: 'event', levelId: 1, label: '反应釜超压爆炸', evidence: evidence('事故名称', sourceFields.事故名称) }
      ],
      edges: [
        { id: 'pe-1', sourceNodeId: 'p-1', targetNodeId: 'p-event', relationType: 'causes' },
        { id: 'pe-2', sourceNodeId: 'p-event', targetNodeId: 'p-1', relationType: 'causes' }
      ]
    }
    const secondReference = {
      nodes: [{ id: 'r-extra', nodeType: 'direct_cause', levelId: 1, label: '阀门破裂', evidence: evidence('直接原因', '阀门破裂') }],
      edges: []
    }

    const summary = summarizeTraceMetrics([
      { caseId: 'case-1', accidentType: '火灾', difficulty: 'difficult', sourceFields, predicted, reference },
      { caseId: 'case-2', accidentType: '爆炸', difficulty: 'regular', sourceFields: { 直接原因: '阀门破裂' }, predicted: { nodes: [], edges: [] }, reference: secondReference }
    ])

    expect(summary.overall.nodePrecision.value).toBeCloseTo(0.4, 8)
    expect(summary.overall.nodeRecall.value).toBeCloseTo(2 / 3, 8)
    expect(summary.overall.nodeF1.value).toBeCloseTo(0.5, 8)
    expect(summary.overall.top1HitRate.value).toBe(0.5)
    expect(summary.overall.top3HitRate.value).toBe(0.5)
    expect(summary.overall.top5HitRate.value).toBe(0.5)
    expect(summary.overall.levelMacroF1.value).toBeCloseTo(1 / 12, 8)
    expect(summary.overall.edgePrecision.value).toBe(0.5)
    expect(summary.overall.evidenceSupportRate.value).toBe(0.6)
    expect(summary.overall.unsupportedNodeRate.value).toBe(0.4)
    expect(summary.byAccidentType['火灾'].caseCount).toBe(1)
    expect(summary.byDifficulty.regular.caseCount).toBe(1)
  })
})
