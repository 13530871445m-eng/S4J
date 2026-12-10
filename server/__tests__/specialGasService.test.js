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

function validScenario() {
  return {
    scenarioKey: 'connection-leak',
    materialId: 'hydrogen-v1',
    equipmentTemplateId: 'gas-cabinet-v1',
    leak: { diameter: { value: 2, unit: 'mm' }, upstreamPressure: { value: 0.8, unit: 'MPa' }, downstreamPressure: { value: 101325, unit: 'Pa' }, temperature: { value: 25, unit: 'C' }, dischargeCoefficient: 0.72 },
    environment: { cabinetVolume: { value: 1.2, unit: 'm3' }, roomVolume: { value: 80, unit: 'm3' }, exhaustFlow: { value: 720, unit: 'm3/h' } },
    telemetry: { sourceType: 'simulation', scenarioId: 'connection-leak', seed: 20260714 },
    barriers: { detectorDelaySeconds: 2, shutdownDelaySeconds: 3, tailGasRemovalEfficiency: 0.8 }
  }
}

function createFixtureService({ pythonRun = async () => ({ status: 'ok', result: { release: { massFlowKgS: 0.01 }, concentration: { timeSeconds: [0, 1], cabinetPpm: [0, 1], roomPpm: [0, 1], releasedMassKg: [0, 0.01], exhaustedMassKg: [0, 0], inventoryMassKg: [0, 0.01], massBalanceResidualKg: [0, 0] } } }) } = {}) {
  const db = new DatabaseSync(':memory:')
  databases.push(db)
  initializeAuthSchema(db)
  initializeValidationSchema(db)
  initializeSpecialGasSchema(db)
  const repository = createSpecialGasRepository(db, { now: () => '2026-07-14T00:00:00.000Z', randomUUID: (() => { let i = 0; return () => `id-${++i}` })() })
  const service = createSpecialGasService({ repository, catalogRegistry: createSpecialGasCatalogRegistry(), pythonRegistry: { run: pythonRun }, jobManager: createJobManager({ concurrency: 1 }), now: () => '2026-07-14T00:00:00.000Z', randomUUID: (() => { let i = 100; return () => `run-${++i}` })() })
  return service
}

async function runFixture(service) {
  const scenario = await service.createScenario(validScenario(), { userId: null })
  const started = await service.startAnalysis(scenario.id, { userId: null })
  await started.promise
  return service.getAnalysisRun(started.runId)
}

describe('special gas analysis service', () => {
  it('maps the normalized leak diameter to the Python release contract', async () => {
    let releasePayload
    const service = createFixtureService({
      pythonRun: async (...args) => {
        const analyzeRequest = args.find((value) => value?.command === 'analyze')
        if (analyzeRequest) releasePayload = analyzeRequest.releasePayload
        return { status: 'ok', result: { release: { massFlowKgS: 0.01 }, concentration: { timeSeconds: [0, 1], cabinetPpm: [0, 1], roomPpm: [0, 1], releasedMassKg: [0, 0.01], exhaustedMassKg: [0, 0], inventoryMassKg: [0, 0.01], massBalanceResidualKg: [0, 0] } } }
      }
    })

    const result = await runFixture(service)

    expect(releasePayload).toMatchObject({ diameterM: 0.002 })
    expect(releasePayload).not.toHaveProperty('leakDiameterM')
    expect(result.status).toBe('complete')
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
