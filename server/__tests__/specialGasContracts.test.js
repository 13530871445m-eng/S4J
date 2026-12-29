import { describe, expect, it } from 'vitest'
import { convertQuantity } from '../../shared/domain/specialGas/units.js'
import { normalizeScenarioInput } from '../../shared/domain/specialGas/schemas/scenario.js'
import { validateTelemetryReplay } from '../../shared/domain/specialGas/schemas/telemetry.js'

describe('special gas contracts', () => {
  it('normalizes engineering units into SI while preserving original input', () => {
    expect(convertQuantity(0.8, 'MPa', 'Pa')).toBe(800000)
    expect(convertQuantity(5, 'mm', 'm')).toBe(0.005)
    const scenario = normalizeScenarioInput({
      materialId: 'hydrogen-v1',
      equipmentTemplateId: 'gas-cabinet-v1',
      leak: { diameter: { value: 2, unit: 'mm' }, upstreamPressure: { value: 0.8, unit: 'MPa' }, downstreamPressure: { value: 101325, unit: 'Pa' }, temperature: { value: 25, unit: 'C' }, dischargeCoefficient: 0.72 },
      environment: { cabinetVolume: { value: 1.2, unit: 'm3' }, roomVolume: { value: 80, unit: 'm3' }, exhaustFlow: { value: 720, unit: 'm3/h' } },
      telemetry: { sourceType: 'simulation', scenarioId: 'connection-leak', seed: 20260714 },
      barriers: { detectorDelaySeconds: 2, shutdownDelaySeconds: 3, tailGasRemovalEfficiency: 0.8 }
    })
    expect(scenario.si.leakDiameterM).toBe(0.002)
    expect(scenario.si.exhaustFlowM3S).toBe(0.2)
    expect(scenario.original.leak.diameter).toEqual({ value: 2, unit: 'mm' })
    const reserved = normalizeScenarioInput({
      materialId: 'hydrogen-v1',
      equipmentTemplateId: 'gas-cabinet-v1',
      leak: { diameter: { value: 2, unit: 'mm' }, upstreamPressure: { value: 0.8, unit: 'MPa' }, downstreamPressure: { value: 101325, unit: 'Pa' }, temperature: { value: 25, unit: 'C' }, dischargeCoefficient: 0.72 },
      environment: { cabinetVolume: { value: 1.2, unit: 'm3' }, roomVolume: { value: 80, unit: 'm3' }, exhaustFlow: { value: 720, unit: 'm3/h' } },
      facilityControls: { exhaustAvailable: true },
      interlockPolicy: { voting: '1oo2', detectorCount: 2 }
    })
    expect(reserved.facilityControls).toEqual({ exhaustAvailable: true })
    expect(reserved.interlockPolicy.voting).toBe('1oo2')
  })

  it('rejects unsupported units and unsafe positive-input violations', () => {
    expect(() => convertQuantity(1, 'psi', 'Pa')).toThrowError(expect.objectContaining({ code: 'UNIT_NOT_SUPPORTED' }))
    expect(() => normalizeScenarioInput({ leak: { diameter: { value: 0, unit: 'mm' } } })).toThrowError(expect.objectContaining({ code: 'INVALID_SCENARIO_INPUT' }))
  })

  it('marks file replay provenance as unverified and rejects malformed samples', () => {
    const replay = validateTelemetryReplay([{ recordedAt: '2026-07-14T00:00:00.000Z', signals: { hydrogenPpm: 10 } }])
    expect(replay.schemaVersion).toBe('telemetry.v2')
    expect(replay.sourceType).toBe('file-replay')
    expect(replay.provenanceStatus).toBe('unverified')
    expect(validateTelemetryReplay({ sourceType: 'external-json', samples: [{ recordedAt: '2026-07-14T00:00:00.000Z', signals: { hydrogenPpm: 10 } }] }).sourceType).toBe('external-json')
    expect(() => validateTelemetryReplay([{ recordedAt: 'not-a-date', signals: {} }])).toThrowError(expect.objectContaining({ code: 'INVALID_TELEMETRY_REPLAY' }))
  })
})
