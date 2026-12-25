import { describe, expect, it } from 'vitest'
import { evaluateLopa } from '../domains/specialGas/calculators/lopaEngine.js'

describe('special gas LOPA engine', () => {
  it('collects structured independence violations without throwing and refuses to multiply PFD', () => {
    const result = evaluateLopa({
      initiatingFrequencyPerYear: 0.1,
      modifiers: [1],
      ipls: [
        { id: 'alarm', pfd: 0.1, independentGroup: 'detector-1' },
        { id: 'shutdown', pfd: 0.01, independentGroup: 'detector-1' }
      ]
    })
    expect(result.status).toBe('invalid-independence')
    expect(result.mitigatedFrequencyPerYear).toBeNull()
    expect(result.independenceViolations).toEqual([
      {
        group: 'detector-1',
        layerIds: ['alarm', 'shutdown'],
        reason: 'duplicate-independent-group'
      }
    ])
  })

  it('flags missing independentGroup without throwing', () => {
    const result = evaluateLopa({
      initiatingFrequencyPerYear: 0.1,
      modifiers: [1],
      ipls: [
        { id: 'unnamed-layer', pfd: 0.1 }
      ]
    })
    expect(result.status).toBe('invalid-independence')
    expect(result.mitigatedFrequencyPerYear).toBeNull()
    expect(result.independenceViolations).toEqual([
      {
        group: null,
        layerIds: ['unnamed-layer'],
        reason: 'missing-independent-group'
      }
    ])
  })

  it('calculates mitigated frequency when layers are independent and returns empty violations', () => {
    const result = evaluateLopa({
      initiatingFrequencyPerYear: 0.1,
      modifiers: [2],
      ipls: [{ id: 'shutdown', pfd: 0.01, independentGroup: 'shutdown' }]
    })
    expect(result.status).toBe('complete')
    expect(result.mitigatedFrequencyPerYear).toBe(0.002)
    expect(result.independenceViolations).toEqual([])
  })
})
