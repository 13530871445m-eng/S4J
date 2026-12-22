import { describe, expect, it } from 'vitest'
import {
  assertNoHeuristicBackfill,
  isHeuristicBackfillRecord,
  listHeuristicBackfillRecords
} from '../services/heuristicBackfill.js'

describe('heuristic backfill markers', () => {
  it('detects heuristic public-snapshot backfill without treating official records as backfill', () => {
    expect(isHeuristicBackfillRecord({ id: 1, _backfillSource: 'heuristic-20260729' })).toBe(true)
    expect(isHeuristicBackfillRecord({ id: 2 })).toBe(false)
    expect(listHeuristicBackfillRecords([
      { id: 1, _backfillSource: 'heuristic-20260729' },
      { id: 2 }
    ])).toHaveLength(1)
  })

  it('refuses to accept heuristic records into an authoritative dataset', () => {
    expect(() => assertNoHeuristicBackfill([
      { id: 8, _backfillSource: 'heuristic-20260729' }
    ], '运行库')).toThrow(/启发式回填/)
  })
})
