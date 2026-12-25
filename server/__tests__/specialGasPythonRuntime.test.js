import { afterAll, describe, expect, it } from 'vitest'
import path from 'node:path'
import {
  PythonWorkerPool,
  buildPythonCandidates,
  createPythonExecutableResolver
} from '../pythonRuntime.js'
import { createPythonServiceRegistry } from '../runtime/pythonServiceRegistry.js'

const serverDir = path.resolve('server')
const getPythonExecutable = createPythonExecutableResolver({
  candidates: buildPythonCandidates({ serverDir })
})

const registry = createPythonServiceRegistry({
  serverDir,
  poolFactory: ({ definition }) => new PythonWorkerPool({
    scriptName: definition.scriptName,
    scriptDir: serverDir,
    getPythonExecutable,
    poolSize: 1
  })
})
registry.register({ id: 'special-gas', scriptName: 'python/special_gas/special_gas_worker.py', timeoutMs: 120000, poolSize: 1 })

afterAll(() => registry.shutdown())

describe('special gas Python runtime', () => {
  it('runs release and concentration commands through the UTF-8 worker boundary', async () => {
    const release = await registry.run('special-gas', {
      command: 'release',
      payload: { upstreamPressurePa: 800000, downstreamPressurePa: 101325, temperatureK: 298.15, diameterM: 0.002, dischargeCoefficient: 0.72, gamma: 1.4, molarMassKgMol: 0.002016 }
    })
    expect(release.status).toBe('ok')
    expect(release.result.massFlowKgS).toBeGreaterThan(0)

    const concentration = await registry.run('special-gas', {
      command: 'concentration',
      payload: { massFlowKgS: release.result.massFlowKgS, durationSeconds: 2, timeStepSeconds: 1, cabinetVolumeM3: 1, roomVolumeM3: 80, mixingFlowM3S: 0.1, exhaustFlowM3S: 0.5 }
    })
    expect(concentration.status).toBe('ok')
    expect(concentration.result.timeSeconds).toHaveLength(3)
  })
})
