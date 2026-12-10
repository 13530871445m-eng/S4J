import { describe, expect, it } from 'vitest'

import {
  meanReciprocalRank,
  ndcgAtK,
  recallAtK,
  summarizeRetrievalMetrics
} from '../validation/metrics/retrieval.js'
import { bootstrapInterval } from '../validation/metrics/bootstrap.js'

const judgments = [
  { candidateId: 'a', grade: 3 },
  { candidateId: 'b', grade: 0 },
  { candidateId: 'c', grade: 2 },
  { candidateId: 'd', grade: 1 }
]

describe('validation retrieval metrics', () => {
  it('calculates known-answer Recall@K and nDCG@K values', () => {
    expect(recallAtK(['a', 'b', 'c', 'd'], judgments, 2)).toMatchObject({
      status: 'evaluable',
      value: 0.5,
      hits: 1,
      relevantTotal: 2
    })
    expect(recallAtK(['b', 'd', 'a', 'c'], judgments, 10).value).toBe(1)

    expect(ndcgAtK(['a', 'c', 'd', 'b'], judgments, 4)).toMatchObject({ status: 'evaluable', value: 1 })
    expect(ndcgAtK(['b', 'd', 'c', 'a'], judgments, 4).value).toBeCloseTo(0.5478, 4)
  })

  it('treats empty results as zero when relevance exists and marks no-relevant queries not evaluable', () => {
    expect(recallAtK([], judgments, 5)).toMatchObject({ status: 'evaluable', value: 0, hits: 0 })
    expect(ndcgAtK([], judgments, 10)).toMatchObject({ status: 'evaluable', value: 0 })

    const noRelevant = [{ candidateId: 'x', grade: 0 }, { candidateId: 'y', grade: 0 }]
    expect(recallAtK([], noRelevant, 5)).toMatchObject({ status: 'not-evaluable', value: null })
    expect(ndcgAtK([], noRelevant, 10)).toMatchObject({ status: 'not-evaluable', value: null })
  })

  it('calculates MRR without dropping missing or empty-result queries', () => {
    const result = meanReciprocalRank([
      { caseId: 'perfect', ranking: ['a', 'b'], judgments },
      { caseId: 'second', ranking: ['b', 'c'], judgments },
      { caseId: 'empty', ranking: [], judgments },
      { caseId: 'no-relevant', ranking: ['x'], judgments: [{ candidateId: 'x', grade: 0 }] }
    ])

    expect(result).toMatchObject({
      status: 'evaluable',
      value: 0.5,
      queryCount: 4,
      evaluableCount: 3,
      notEvaluableCount: 1,
      notEvaluableCaseIds: ['no-relevant']
    })
  })

  it('reports overall and subgroup denominators instead of silently dropping cases', () => {
    const cases = [
      { caseId: 'fire-regular', accidentType: '火灾', difficulty: 'regular', ranking: ['a', 'b', 'c'], judgments },
      { caseId: 'fire-difficult', accidentType: '火灾', difficulty: 'difficult', ranking: [], judgments },
      { caseId: 'leak-regular', accidentType: '泄漏', difficulty: 'regular', ranking: ['x'], judgments: [{ candidateId: 'x', grade: 0 }] }
    ]

    const summary = summarizeRetrievalMetrics(cases)

    expect(summary.overall.queryCount).toBe(3)
    expect(summary.overall.recallAt5).toMatchObject({ evaluableCount: 2, notEvaluableCount: 1, mean: 0.5 })
    expect(summary.overall.mrr).toMatchObject({ evaluableCount: 2, notEvaluableCount: 1, mean: 0.5 })
    expect(summary.overall.notEvaluableCaseIds).toContain('leak-regular')
    expect(summary.byAccidentType['火灾'].queryCount).toBe(2)
    expect(summary.byAccidentType['泄漏'].recallAt10.status).toBe('not-evaluable')
    expect(summary.byDifficulty.regular.queryCount).toBe(2)
    expect(summary.byDifficulty.difficult.queryCount).toBe(1)
  })

  it('produces deterministic bootstrap confidence intervals for a fixed seed', () => {
    const statistic = (values) => values.reduce((sum, value) => sum + value, 0) / values.length
    const first = bootstrapInterval([1, 2, 3, 4], statistic, { iterations: 500, seed: 20260713 })
    const second = bootstrapInterval([1, 2, 3, 4], statistic, { iterations: 500, seed: 20260713 })

    expect(second).toEqual(first)
    expect(first).toMatchObject({ status: 'evaluable', estimate: 2.5, iterations: 500, sampleSize: 4 })
    expect(first.lower).toBeLessThanOrEqual(first.estimate)
    expect(first.upper).toBeGreaterThanOrEqual(first.estimate)
    expect(bootstrapInterval([], statistic, { seed: 1 })).toMatchObject({ status: 'not-evaluable', estimate: null })
  })
})
