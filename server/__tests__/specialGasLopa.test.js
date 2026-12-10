import { describe, expect, it } from 'vitest'
import { evaluateLopa } from '../domains/specialGas/calculators/lopaEngine.js'

describe('special gas LOPA engine', () => {
  it('rejects duplicate independent protection layers', () => {
    expect(() => evaluateLopa({
      initiatingFrequencyPerYear: 0.1,
      modifiers: [1],
      ipls: [
        { id: 'alarm', pfd: 0.1, independentGroup: 'detector-1' },
        { id: 'shutdown', pfd: 0.01, independentGroup: 'detector-1' }
      ]
    })).toThrow('保护层不独立')
  })

  it('calculates mitigated frequency when layers are independent', () => {
    expect(evaluateLopa({ initiatingFrequencyPerYear: 0.1, modifiers: [2], ipls: [{ id: 'shutdown', pfd: 0.01, independentGroup: 'shutdown' }] }).mitigatedFrequencyPerYear).toBe(0.002)
  })
})
