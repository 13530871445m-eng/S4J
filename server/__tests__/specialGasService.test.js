import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { createJobManager } from '../services/workbench/jobManager.js'
import { initializeAuthSchema } from '../auth/schema.js'
import { initializeValidationSchema } from '../validation/schema.js'
import { initializeSpecialGasSchema } from '../domains/specialGas/schema.js'
import { createSpecialGasRepository } from '../domains/specialGas/repository.js'
import { createSpecialGasCatalogRegistry } from '../domains/specialGas/catalogRegistry.js'
import { createSpecialGasService } from '../domains/specialGas/application/service.js'

const databases = []
afterEach(() => { for (const db of databases.splice(0)) db.close() })

function validScenario(overrides = {}) {
  return {
    scenarioKey: 'connection-leak',
    materialId: 'hydrogen-v1',
    equipmentTemplateId: 'gas-cabinet-v1',
    leak: { diameter: { value: 2, unit: 'mm' }, upstreamPressure: { value: 0.8, unit: 'MPa' }, downstreamPressure: { value: 101325, unit: 'Pa' }, temperature: { value: 25, unit: 'C' }, dischargeCoefficient: 0.72 },
    environment: { cabinetVolume: { value: 1.2, unit: 'm3' }, roomVolume: { value: 80, unit: 'm3' }, exhaustFlow: { value: 720, unit: 'm3/h' } },
    telemetry: { sourceType: 'simulation', scenarioId: 'connection-leak', seed: 20260714 },
    barriers: { detectorDelaySeconds: 2, shutdownDelaySeconds: 3, tailGasRemovalEfficiency: 0.8 },
    ...overrides
  }
}

function createFixtureService({ pythonRun = async (id, req) => {
  if (req?.command === 'consequence') {
    return { status: 'ok', result: { status: 'complete', materialId: req.payload.materialId, thresholdCrossings: [{ id: 'hydrogen-25pct-lel', crossed: true, timeSeconds: 0.8, peakObservedPpm: 15000, durationAboveSeconds: 0.2, sourceRef: 'gb-t-50493-2019', sourceLocator: '25% LEL' }] } }
  }
  return { status: 'ok', result: { release: { massFlowKgS: 0.01 }, concentration: { timeSeconds: [0, 1], cabinetPpm: [0, 15000], roomPpm: [0, 15000], releasedMassKg: [0, 0.01], exhaustedMassKg: [0, 0], inventoryMassKg: [0, 0.01], massBalanceResidualKg: [0, 0] } } }
} } = {}) {
  const db = new DatabaseSync(':memory:')
  databases.push(db)
  initializeAuthSchema(db)
  initializeValidationSchema(db)
  initializeSpecialGasSchema(db)
  const repository = createSpecialGasRepository(db, { now: () => '2026-07-14T00:00:00.000Z', randomUUID: (() => { let i = 0; return () => `id-${++i}` })() })
  const service = createSpecialGasService({ repository, catalogRegistry: createSpecialGasCatalogRegistry(), pythonRegistry: { run: pythonRun }, jobManager: createJobManager({ concurrency: 1 }), now: () => '2026-07-14T00:00:00.000Z', randomUUID: (() => { let i = 100; return () => `run-${++i}` })() })
  return service
}

async function runFixture(service, overrides = {}) {
  const scenario = await service.createScenario(validScenario(overrides), { userId: null })
  const started = await service.startAnalysis(scenario.id, { userId: null })
  await started.promise
  return service.getAnalysisRun(started.runId)
}

describe('special gas analysis service', () => {
  it('maps normalized leak diameter, passes series + barriers + default detector threshold, and avoids interlock data-insufficient', async () => {
    let releasePayload
    let consequencePayload
    const service = createFixtureService({
      pythonRun: async (_id, req) => {
        if (req?.command === 'analyze') {
          releasePayload = req.releasePayload
          return { status: 'ok', result: { release: { massFlowKgS: 0.01 }, concentration: { timeSeconds: [0, 1], cabinetPpm: [0, 12000], roomPpm: [0, 12000], releasedMassKg: [0, 0.01], exhaustedMassKg: [0, 0], inventoryMassKg: [0, 0.01], massBalanceResidualKg: [0, 0] } } }
        }
        if (req?.command === 'consequence') {
          consequencePayload = req.payload
          return { status: 'ok', result: { status: 'complete', thresholdCrossings: [{ id: 'hydrogen-25pct-lel', crossed: true, timeSeconds: 0.833333, peakObservedPpm: 12000, durationAboveSeconds: 0.166667, sourceRef: 'gb-t-50493-2019', sourceLocator: '25% LEL' }] } }
        }
        return { status: 'ok', result: {} }
      }
    })

    const result = await runFixture(service)

    expect(releasePayload).toMatchObject({ diameterM: 0.002 })
    expect(releasePayload).not.toHaveProperty('leakDiameterM')
    expect(consequencePayload.series).toEqual([
      { timeSeconds: 0, cabinetPpm: 0, roomPpm: 0 },
      { timeSeconds: 1, cabinetPpm: 12000, roomPpm: 12000 }
    ])
    expect(consequencePayload.concentrationPpm).toBe(12000)
    expect(consequencePayload.thresholdReferences.length).toBeGreaterThan(0)
    expect(result.status).toBe('complete')
    expect(result.result.interlock.status).toBe('complete')
    expect(result.result.interlock.triggered).toBe(true)
    expect(result.result.interlock.thresholdPpm).toBe(10000)
    // Interlock detection uses the interpolated threshold crossing (10000/12000 s), aligned with the consequence model.
    const crossing = 10000 / 12000
    const eventTimes = result.result.interlock.events.map((e) => e.timeSeconds)
    ;[crossing, crossing + 2, crossing + 5, crossing + 5].forEach((expected, index) => {
      expect(eventTimes[index]).toBeCloseTo(expected, 6)
    })
    expect(result.result.fmea.rows).toHaveLength(5)
    expect(result.result.hazop.deviations.length).toBeGreaterThan(0)
    expect(result.result.conclusions.length).toBeGreaterThan(0)
    expect(result.result.conclusions.every((item) => Array.isArray(item.evidenceRefs) && item.evidenceRefs.length > 0)).toBe(true)
    expect(result.result.lopa.status).toBe('complete')
    expect(result.result.lopa.mitigatedFrequencyPerYear).toBeGreaterThan(0)
    expect(result.modelVersion).toBe('special-gas-v1')
    expect(result.result.modelVersion).toBe('special-gas-v1')
  })

  it('runs LHS/Sobol uncertainty v2 from the stored scenario baseline', async () => {
    let captured = null
    const service = createFixtureService({
      pythonRun: async (_id, req) => {
        if (req?.command === 'uncertainty-v2') {
          captured = req
          return { status: 'ok', result: { method: 'lhs-sobol', p50: 0.01, sensitivityRanking: [] } }
        }
        return { status: 'ok', result: { release: { massFlowKgS: 0.01 }, concentration: { timeSeconds: [0, 1], cabinetPpm: [0, 12000], roomPpm: [0, 12000], releasedMassKg: [0, 0.01], exhaustedMassKg: [0, 0], inventoryMassKg: [0, 0.01], massBalanceResidualKg: [0, 0] } } }
      }
    })
    const run = await runFixture(service)
    const result = await service.runUncertainty(run.id, { iterations: 16, seed: 7 })
    expect(result.method).toBe('lhs-sobol')
    expect(captured.command).toBe('uncertainty-v2')
    expect(captured.iterations).toBe(16)
    expect(captured.seed).toBe(7)
    expect(captured.payload.target).toBe('release')
    expect(captured.payload.ranges.diameterM[0]).toBeCloseTo(0.0018)
    expect(captured.payload.ranges.diameterM[1]).toBeCloseTo(0.0022)
    await expect(service.runUncertainty('missing-run')).rejects.toMatchObject({ code: 'SPECIAL_GAS_RUN_NOT_FOUND' })
  })

  it('recovers declared location delays on tradeoff rescans', async () => {
    let captured = null
    const service = createFixtureService({
      pythonRun: async (_id, req) => {
        if (req?.command === 'tradeoff') {
          captured = req
          return { status: 'ok', result: { candidates: [] } }
        }
        return { status: 'ok', result: { release: { massFlowKgS: 0.01 }, concentration: { timeSeconds: [0, 1], cabinetPpm: [0, 12000], roomPpm: [0, 12000], releasedMassKg: [0, 0.01], exhaustedMassKg: [0], inventoryMassKg: [0, 0.01], massBalanceResidualKg: [0, 0] } } }
      }
    })
    const run = await runFixture(service, { locationDelaySeconds: { room: 5 } })
    await service.runTradeoff(run.id, { votingPolicies: ['1oo1'], detectorLocations: ['room'] })
    expect(captured.payload.locationDelaySeconds).toEqual({ room: 5 })
  })

  it('falls back to gas-phase steady release when a declared liquefied state is thermodynamically invalid', async () => {
    let releasePayload = null
    const service = createFixtureService({
      pythonRun: async (_id, req) => {
        if (req?.command === 'analyze') releasePayload = req.releasePayload
        const mode = req?.releasePayload?.mode || 'steady'
        return { status: 'ok', result: { release: { massFlowKgS: 0.01, mode }, concentration: { timeSeconds: [0, 1], cabinetPpm: [0, 12000], roomPpm: [0, 12000], releasedMassKg: [0, 0.01], exhaustedMassKg: [0], inventoryMassKg: [0, 0.01], massBalanceResidualKg: [0, 0] } } }
      }
    })
    const legacy = await runFixture(service, {
      materialId: 'phosphine-v1',
      schemaVersion: 'special-gas-scenario-v2',
      storage: { phase: 'liquefied', fillFraction: 0.8 },
      leak: { diameter: { value: 0.6, unit: 'mm' }, upstreamPressure: { value: 0.7, unit: 'MPa' }, downstreamPressure: { value: 101325, unit: 'Pa' }, temperature: { value: 25, unit: 'C' }, dischargeCoefficient: 0.72, rfoDiameterM: 0.0003 }
    })
    expect(legacy.status).toBe('complete')
    expect(releasePayload.mode).toBe('steady')
    expect(legacy.result.limitations.some((item) => item.includes('回退为气相稳态释放'))).toBe(true)
    await runFixture(service, {
      materialId: 'phosphine-v1',
      schemaVersion: 'special-gas-scenario-v2',
      storage: { phase: 'liquefied', fillFraction: 0.8 },
      leak: { diameter: { value: 0.6, unit: 'mm' }, upstreamPressure: { value: 4.2, unit: 'MPa' }, downstreamPressure: { value: 101325, unit: 'Pa' }, temperature: { value: 25, unit: 'C' }, dischargeCoefficient: 0.72, rfoDiameterM: 0.0003 }
    })
    expect(releasePayload.mode).toBe('two-phase')
  })

  it('clamps uncertainty iterations before calling the Python worker', async () => {
    let captured = null
    const service = createFixtureService({
      pythonRun: async (_id, req) => {
        if (req?.command === 'uncertainty-v2') {
          captured = req
          return { status: 'ok', result: { method: 'lhs-sobol' } }
        }
        return { status: 'ok', result: { release: { massFlowKgS: 0.01 }, concentration: { timeSeconds: [0, 1], cabinetPpm: [0, 12000], roomPpm: [0, 12000], releasedMassKg: [0, 0.01], exhaustedMassKg: [0], inventoryMassKg: [0, 0.01], massBalanceResidualKg: [0, 0] } } }
      }
    })
    const run = await runFixture(service)
    await service.runUncertainty(run.id, { iterations: 100000000 })
    expect(captured.iterations).toBe(1024)
    await service.runUncertainty(run.id, { iterations: 1 })
    expect(captured.iterations).toBe(8)
  })

  it('applies RFO cap and saturation-safe default ranges in uncertainty baselines', async () => {
    let captured = null
    const service = createFixtureService({
      pythonRun: async (_id, req) => {
        if (req?.command === 'uncertainty-v2') {
          captured = req
          return { status: 'ok', result: { method: 'lhs-sobol' } }
        }
        return { status: 'ok', result: { release: { massFlowKgS: 0.01, mode: req?.releasePayload?.mode || 'steady' }, concentration: { timeSeconds: [0, 1], cabinetPpm: [0, 12000], roomPpm: [0, 12000], releasedMassKg: [0, 0.01], exhaustedMassKg: [0], inventoryMassKg: [0, 0.01], massBalanceResidualKg: [0, 0] } } }
      }
    })
    const rfoRun = await runFixture(service, {
      leak: { diameter: { value: 2, unit: 'mm' }, upstreamPressure: { value: 0.8, unit: 'MPa' }, downstreamPressure: { value: 101325, unit: 'Pa' }, temperature: { value: 25, unit: 'C' }, dischargeCoefficient: 0.72, rfoDiameterM: 0.0003 }
    })
    await service.runUncertainty(rfoRun.id)
    expect(captured.payload.baseline.diameterM).toBeCloseTo(0.0003)
    expect(captured.payload.baseline.rfoDiameterM).toBeCloseTo(0.0003)
    expect(captured.payload.ranges.diameterM[1]).toBeLessThanOrEqual(0.00033)

    const nearSaturation = await runFixture(service, {
      materialId: 'phosphine-v1',
      schemaVersion: 'special-gas-scenario-v2',
      storage: { phase: 'liquefied', fillFraction: 0.8 },
      leak: { diameter: { value: 0.6, unit: 'mm' }, upstreamPressure: { value: 3.7, unit: 'MPa' }, downstreamPressure: { value: 101325, unit: 'Pa' }, temperature: { value: 25, unit: 'C' }, dischargeCoefficient: 0.72, rfoDiameterM: 0.0003 }
    })
    await service.runUncertainty(nearSaturation.id)
    expect(captured.payload.baseline.mode).toBe('two-phase')
    const [low] = captured.payload.ranges.upstreamPressurePa
    expect(low).toBeGreaterThanOrEqual(3.7e6 * 0.9)
    // P_sat(25 °C) for phosphine is ~3.63 MPa; the lower bound must stay on the liquid side.
    expect(low).toBeGreaterThan(3.63e6 * 1.01)
  })

  it('rejects uncertainty for runs that have not completed', async () => {
    const service = createFixtureService({ pythonRun: async () => { throw new Error('boom') } })
    const scenario = await service.createScenario(validScenario(), { userId: null })
    const started = service.startAnalysis(scenario.id, { userId: null })
    await started.promise.catch(() => {})
    const run = service.getAnalysisRun(started.runId)
    expect(run.status).toBe('failed')
    await expect(service.runUncertainty(run.id)).rejects.toMatchObject({ code: 'SPECIAL_GAS_RUN_NOT_COMPLETE' })
  })

  it('persists tradeoff rescans and uncertainty supplements with traceable result hashes', async () => {
    const service = createFixtureService({
      pythonRun: async (_id, req) => {
        if (req?.command === 'tradeoff') {
          const voting = req.payload.votingPolicies?.[0] || '1oo1'
          const location = req.payload.detectorLocations?.[0] || 'cabinet-exhaust'
          const tripTimeSeconds = voting === '2oo3' ? 0.5 : 1.2
          const candidate = { voting, detectorLocation: location, tripTimeSeconds, missedTrip: false, spuriousTripScore: 1, pfdScore: 1, shutdownDelayScore: tripTimeSeconds }
          return { status: 'ok', result: { schemaVersion: 'interlock-tradeoff-v2', candidates: [candidate], recommended: candidate } }
        }
        if (req?.command === 'uncertainty-v2') {
          return { status: 'ok', result: { method: 'lhs-sobol', iterations: 16, p5: 0.01, p50: 0.02, p95: 0.03, sensitivityRanking: [{ parameter: 'diameterM', spearmanRho: 0.9 }] } }
        }
        return { status: 'ok', result: { release: { massFlowKgS: 0.01 }, concentration: { timeSeconds: [0, 1], cabinetPpm: [0, 12000], roomPpm: [0, 12000], releasedMassKg: [0, 0.01], exhaustedMassKg: [0], inventoryMassKg: [0, 0.01], massBalanceResidualKg: [0, 0] } } }
      }
    })
    const run = await runFixture(service)
    const baseResultHash = run.resultHash
    const rescan = await service.runTradeoff(run.id, { votingPolicies: ['2oo3'], detectorLocations: ['room'] })
    expect(rescan.candidates).toHaveLength(2)
    expect(rescan.recommended.voting).toBe('2oo3')
    const stored = service.getAnalysisRun(run.id)
    expect(stored.result.tradeoff.candidates).toHaveLength(2)
    expect(stored.result.tradeoff.recommended.voting).toBe('2oo3')
    expect(stored.result.tradeoff.rescanCount).toBe(1)
    expect(stored.result.baseResultHash).toBe(baseResultHash)
    expect(stored.resultHash).not.toBe(baseResultHash)
    expect(stored.result.postAnalysis.tradeoffUpdatedAt).toBeTruthy()

    const uncertainty = await service.runUncertainty(run.id, { iterations: 16, seed: 7 })
    expect(uncertainty.method).toBe('lhs-sobol')
    const storedAfterUncertainty = service.getAnalysisRun(run.id)
    expect(storedAfterUncertainty.result.uncertainty).toEqual(uncertainty)
    expect(storedAfterUncertainty.result.tradeoff.candidates).toHaveLength(2)
    expect(storedAfterUncertainty.result.baseResultHash).toBe(baseResultHash)
    expect(storedAfterUncertainty.result.postAnalysis.uncertaintyUpdatedAt).toBeTruthy()
    expect(storedAfterUncertainty.resultHash).not.toBe(stored.resultHash)
    expect(storedAfterUncertainty.resultHash).not.toBe(baseResultHash)
  })

  it('consumes non-throwing invalid-independence LOPA result without failing the analysis run', async () => {
    const service = createFixtureService()
    const result = await runFixture(service, {
      lopa: {
        initiatingFrequencyPerYear: 0.1,
        modifiers: [1],
        ipls: [
          { id: 'detector-alarm', pfd: 0.1, independentGroup: 'shared-plc' },
          { id: 'esd-shutdown', pfd: 0.01, independentGroup: 'shared-plc' }
        ]
      }
    })
    expect(result.status).toBe('complete')
    expect(result.result.lopa.status).toBe('invalid-independence')
    expect(result.result.lopa.mitigatedFrequencyPerYear).toBeNull()
    expect(result.result.lopa.independenceViolations).toEqual([
      { group: 'shared-plc', layerIds: ['detector-alarm', 'esd-shutdown'], reason: 'duplicate-independent-group' }
    ])
  })

  it('fails the run when the physics service fails and never fabricates a complete result', async () => {
    const service = createFixtureService({ pythonRun: async () => { throw new Error('physics offline') } })
    const scenario = await service.createScenario(validScenario(), { userId: null })
    const started = await service.startAnalysis(scenario.id, { userId: null })
    await expect(started.promise).rejects.toThrow('physics offline')
    expect(service.getAnalysisRun(started.runId)).toMatchObject({ status: 'failed', errorCode: 'CALCULATION_FAILED' })
  })

  it('surfaces a readable Python runtime unavailable message when the worker cannot spawn', async () => {
    const service = createFixtureService({ pythonRun: async () => { throw new Error('spawn python ENOENT') } })
    const scenario = await service.createScenario(validScenario(), { userId: null })
    const started = await service.startAnalysis(scenario.id, { userId: null })
    await expect(started.promise).rejects.toThrow('spawn python ENOENT')
    const run = service.getAnalysisRun(started.runId)
    expect(run.status).toBe('failed')
    expect(run.errorCode).toBe('CALCULATION_FAILED')
    expect(run.errorMessage).toContain('Python 算法运行时不可用')
    expect(run.errorMessage).toContain('S4J_PYTHON_PATH')
  })

  it('binds every formal result section to evidence records', async () => {
    const service = createFixtureService()
    const result = await runFixture(service)
    expect(result.result.evidenceRefs.length).toBeGreaterThan(0)
    expect(service.listEvidence(result.id).every((item) => item.sourceRef && item.sourceLocator)).toBe(true)
  })
})
