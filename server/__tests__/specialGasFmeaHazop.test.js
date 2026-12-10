import { describe, expect, it } from 'vitest'
import { buildFmea } from '../domains/specialGas/calculators/fmeaEngine.js'
import { buildHazop } from '../domains/specialGas/calculators/hazopEngine.js'

describe('special gas FMEA and HAZOP engines', () => {
  it('returns traceable FMEA scoring and evidence-bound HAZOP deviations', () => {
    const fmea = buildFmea({ equipment: { id: 'gas-cabinet-v1', name: '气柜', barrierIds: ['detector-v1'] }, scenario: { id: 's-1' } })
    expect(fmea.rows.length).toBeGreaterThan(0)
    expect(fmea.rows[0]).toMatchObject({ notProbability: true })
    const hazop = buildHazop({
      equipment: { id: 'gas-cabinet-v1', hazopRules: [{ parameter: 'pressure', guidewords: ['more'] }] },
      scenario: { evidence: [{ sourceRef: 'e-1', sourceLocator: 'scenario.pressure' }] },
      guidewords: ['more']
    })
    expect(hazop.deviations[0]).toMatchObject({ guideword: 'more', sourceRef: 'e-1' })
  })
})
