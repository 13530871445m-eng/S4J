import { describe, it, expect } from 'vitest'
import {
  extractWaterfallPaths,
  simulateInterventionImpact,
  buildWaterfallSnapshot
} from '../accimapCascade'

// --- Helpers ---

const makeCause = (num, levelId, label) => ({ num, levelId, label })

const makeAccident = (id, causes, severityScore = 50) => ({
  id,
  severityScore,
  accimapCauseRecords: causes.map((c) => ({
    num: c.num,
    levelId: c.levelId,
    label: c.label,
    source: 'manual',
    confidence: 0.8
  }))
})

const SIMPLE_CAUSES = [
  makeCause(1, 6, '组织因素A'),
  makeCause(2, 5, '监管因素B'),
  makeCause(3, 4, '不安全行为C'),
  makeCause(4, 3, '不安全状态D'),
  makeCause(5, 2, '事故E')
]

const secondaryCauseMap = new Map(
  SIMPLE_CAUSES.map((c) => [c.num, c])
)

// --- extractWaterfallPaths ---

describe('extractWaterfallPaths', () => {
  it('returns empty array for no accidents', () => {
    expect(extractWaterfallPaths([])).toEqual([])
  })

  it('returns empty array when accidents have fewer than 2 causes', () => {
    const accidents = [
      makeAccident('a1', [SIMPLE_CAUSES[0]], 50)
    ]
    expect(extractWaterfallPaths(accidents)).toEqual([])
  })

  it('extracts paths from multi-level causes and sorts by cascadeScore', () => {
    const accidents = [
      makeAccident('a1', SIMPLE_CAUSES.slice(0, 3), 80),
      makeAccident('a2', SIMPLE_CAUSES.slice(0, 4), 60)
    ]
    const paths = extractWaterfallPaths(accidents)
    expect(paths.length).toBeGreaterThan(0)
    // Should be sorted descending by cascadeScore
    for (let i = 1; i < paths.length; i++) {
      expect(paths[i - 1].cascadeScore).toBeGreaterThanOrEqual(paths[i].cascadeScore)
    }
  })

  it('respects topK limit', () => {
    const accidents = [
      makeAccident('a1', SIMPLE_CAUSES, 70),
      makeAccident('a2', SIMPLE_CAUSES, 60)
    ]
    const paths = extractWaterfallPaths(accidents, { topK: 3 })
    expect(paths.length).toBeLessThanOrEqual(3)
  })

  it('aggregates counts for duplicate paths across accidents', () => {
    const causes = SIMPLE_CAUSES.slice(0, 3)
    const accidents = [
      makeAccident('a1', causes, 50),
      makeAccident('a2', causes, 70)
    ]
    const paths = extractWaterfallPaths(accidents)
    // The first path should reference both accidents
    const topPath = paths[0]
    expect(topPath.sampleCount).toBe(2)
    expect(topPath.count).toBeGreaterThanOrEqual(2)
  })

  it('handles missing levels gracefully (causes in only some levels)', () => {
    const sparseCauses = [SIMPLE_CAUSES[0], SIMPLE_CAUSES[4]] // L6 and L2 only
    const accidents = [makeAccident('a1', sparseCauses, 40)]
    const paths = extractWaterfallPaths(accidents)
    expect(paths.length).toBeGreaterThan(0)
    // Each path should have exactly 2 items (L6 and L2)
    paths.forEach((p) => {
      expect(p.pathItems.length).toBe(2)
    })
  })

  it('produces correct path label format', () => {
    const causes = SIMPLE_CAUSES.slice(0, 2)
    const accidents = [makeAccident('a1', causes, 50)]
    const paths = extractWaterfallPaths(accidents)
    expect(paths[0].label).toMatch(/^L\d+:.+ -> L\d+:.+$/)
  })

  it('includes coverage percentage', () => {
    const accidents = [
      makeAccident('a1', SIMPLE_CAUSES.slice(0, 2), 50),
      makeAccident('a2', SIMPLE_CAUSES.slice(0, 2), 60)
    ]
    const paths = extractWaterfallPaths(accidents)
    expect(paths[0].coverage).toBeGreaterThan(0)
    expect(paths[0].coverage).toBeLessThanOrEqual(100)
  })

  it('handles zero severity gracefully', () => {
    const accidents = [
      makeAccident('a1', SIMPLE_CAUSES.slice(0, 2), 0)
    ]
    const paths = extractWaterfallPaths(accidents)
    expect(paths.length).toBeGreaterThan(0)
    expect(paths[0].cascadeScore).toBeGreaterThanOrEqual(0)
  })
})

// --- simulateInterventionImpact ---

describe('simulateInterventionImpact', () => {
  it('returns empty array for no accidents', () => {
    expect(simulateInterventionImpact([])).toEqual([])
  })

  it('ranks causes by reduction percentage descending', () => {
    const accidents = [
      makeAccident('a1', SIMPLE_CAUSES.slice(0, 4), 80),
      makeAccident('a2', SIMPLE_CAUSES.slice(0, 3), 60)
    ]
    const result = simulateInterventionImpact(accidents, secondaryCauseMap)
    expect(result.length).toBeGreaterThan(0)
    for (let i = 1; i < result.length; i++) {
      expect(result[i - 1].reductionPct).toBeGreaterThanOrEqual(result[i].reductionPct)
    }
  })

  it('respects topK limit', () => {
    const accidents = [makeAccident('a1', SIMPLE_CAUSES, 70)]
    const result = simulateInterventionImpact(accidents, secondaryCauseMap, { topK: 2 })
    expect(result.length).toBeLessThanOrEqual(2)
  })

  it('uses labels from secondaryCauseMap', () => {
    const accidents = [makeAccident('a1', SIMPLE_CAUSES.slice(0, 2), 50)]
    const result = simulateInterventionImpact(accidents, secondaryCauseMap)
    result.forEach((item) => {
      expect(item.label).not.toMatch(/^Cause-/)
    })
  })

  it('falls back to Cause-N label when not in map', () => {
    const accidents = [
      makeAccident('a1', [makeCause(999, 3, '未知')], 50)
    ]
    const result = simulateInterventionImpact(accidents, new Map())
    expect(result[0].label).toBe('Cause-999')
  })

  it('reduction percentages sum is bounded', () => {
    const accidents = [makeAccident('a1', SIMPLE_CAUSES, 80)]
    const result = simulateInterventionImpact(accidents, secondaryCauseMap)
    const total = result.reduce((sum, r) => sum + r.reductionPct, 0)
    expect(total).toBeLessThanOrEqual(100.01) // floating point tolerance
  })
})

// --- buildWaterfallSnapshot ---

describe('buildWaterfallSnapshot', () => {
  it('returns snapshot with correct structure', () => {
    const accidents = [makeAccident('a1', SIMPLE_CAUSES.slice(0, 3), 60)]
    const snapshot = buildWaterfallSnapshot(accidents, secondaryCauseMap)
    expect(snapshot).toHaveProperty('generatedAt')
    expect(snapshot).toHaveProperty('accidentCount', 1)
    expect(snapshot).toHaveProperty('paths')
    expect(snapshot).toHaveProperty('interventions')
    expect(Array.isArray(snapshot.paths)).toBe(true)
    expect(Array.isArray(snapshot.interventions)).toBe(true)
  })

  it('handles empty data', () => {
    const snapshot = buildWaterfallSnapshot([], secondaryCauseMap)
    expect(snapshot.accidentCount).toBe(0)
    expect(snapshot.paths).toEqual([])
    expect(snapshot.interventions).toEqual([])
  })

  it('generatedAt is valid ISO string', () => {
    const snapshot = buildWaterfallSnapshot([], secondaryCauseMap)
    expect(new Date(snapshot.generatedAt).toISOString()).toBe(snapshot.generatedAt)
  })
})
