import { describe, expect, it } from 'vitest'
import { buildEvidenceRecords } from '../domains/specialGas/evidence/evidenceBuilder.js'

describe('special gas evidence builder', () => {
  it('binds each formal result section to a source reference and locator', () => {
    const records = buildEvidenceRecords('run-1', {
      release: { massFlowKgS: 0.1 },
      concentration: { roomPpm: [0, 1] },
      interlock: { events: [] },
      fmea: { rows: [] },
      hazop: { deviations: [] },
      lopa: { mitigatedFrequencyPerYear: 0.001 },
      consequence: { thresholdCrossings: [] }
    }, { randomUUID: (() => { let i = 0; return () => `e-${++i}` })() })
    expect(records).toHaveLength(7)
    expect(records.every((item) => item.runId === 'run-1' && item.sourceRef && item.sourceLocator)).toBe(true)
  })
})
