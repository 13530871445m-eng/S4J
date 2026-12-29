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
    expect(result.result.interlock.events.map((e) => e.timeSeconds)).toEqual([1, 3, 6, 6])
    expect(result.result.fmea.rows).toHaveLength(5)
    expect(result.result.hazop.deviations.length).toBeGreaterThan(0)
    expect(result.result.conclusions.length).toBeGreaterThan(0)
    expect(result.result.conclusions.every((item) => Array.isArray(item.evidenceRefs) && item.evidenceRefs.length > 0)).toBe(true)
    expect(result.result.lopa.status).toBe('complete')
    expect(result.result.lopa.mitigatedFrequencyPerYear).toBeGreaterThan(0)
    expect(result.modelVersion).toBe('special-gas-v1')
    expect(result.result.modelVersion).toBe('special-gas-v1')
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

  it('binds every formal result section to evidence records', async () => {
    const service = createFixtureService()
    const result = await runFixture(service)
    expect(result.result.evidenceRefs.length).toBeGreaterThan(0)
    expect(service.listEvidence(result.id).every((item) => item.sourceRef && item.sourceLocator)).toBe(true)
  })
})
