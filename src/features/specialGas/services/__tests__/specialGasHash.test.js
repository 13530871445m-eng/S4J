import { describe, expect, it } from 'vitest'
import { buildSpecialGasHash, parseSpecialGasHash } from '../specialGasHash.js'

describe('special gas hash deep links', () => {
  it('roundtrips step and run id', () => {
    const hash = buildSpecialGasHash({ step: 'barriers', runId: 'run-9' })
    expect(hash).toBe('#/special-gas?step=barriers&run=run-9')
    expect(parseSpecialGasHash(hash)).toEqual({ view: 'special-gas', step: 'barriers', runId: 'run-9' })
  })
})
