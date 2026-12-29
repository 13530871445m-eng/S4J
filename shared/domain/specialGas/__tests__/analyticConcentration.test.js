import { describe, expect, it } from 'vitest'
import { interpolateCrossingTime, simulateIndependentTwoZone } from '../analyticConcentration.js'
import { SPECIAL_GAS_VALIDATION_CASES_24 } from '../validationCases24.js'

describe('independent special-gas concentration reference', () => {
  it('conserves mass for a constant leak with LEV capture', () => {
    const result = simulateIndependentTwoZone({
      massFlowKgS: 0.001,
      cabinetVolumeM3: 1.2,
      roomVolumeM3: 80,
      exhaustFlowM3S: 0.2,
      levFlowM3S: 0.2,
      mixingFlowM3S: 0.1,
      durationSeconds: 10,
      timeStepSeconds: 1,
      molarMassKgMol: 0.002016,
      temperatureK: 298.15,
      pressurePa: 101325,
      detectorAvailable: false,
      shutdownAvailable: false
    })
    const last = result.series.at(-1)
    expect(Math.abs(last.massBalanceResidualKg)).toBeLessThan(1e-9)
    expect(last.releasedMassKg).toBeCloseTo(0.01, 8)
    expect(result.series[0].cabinetPpm).toBe(0)
  })

  it('interpolates the first threshold crossing between samples', () => {
    const time = interpolateCrossingTime([
      { timeSeconds: 0, roomPpm: 0 },
      { timeSeconds: 2, roomPpm: 10 }
    ], 'roomPpm', 5)
    expect(time).toBeCloseTo(1, 8)
  })

  it('fills 24 independent references with threshold crossings and evidence keys', () => {
    expect(SPECIAL_GAS_VALIDATION_CASES_24).toHaveLength(24)
    for (const item of SPECIAL_GAS_VALIDATION_CASES_24) {
      expect(item.reference.thresholdCrossings.length).toBeGreaterThan(0)
      expect(item.reference.evidence.required).toHaveLength(7)
      expect(item.reference.release.massFlowKgS).toBeGreaterThan(0)
    }
  })
})
