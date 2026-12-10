import { describe, expect, it, vi } from 'vitest'
import { createToolRegistry } from '../services/agent/toolRegistry.js'
import { createBnModelRepository } from '../services/agent/bnModelRepository.js'
import { registerBnAgentTools } from '../services/agent/tools/bnTools.js'

const FIXED_NOW_MS = Date.UTC(2026, 7, 4, 12, 0, 0)
const THIRTY_MINUTES_MS = 30 * 60 * 1000

function buildSampleModelMetadata() {
  return {
    status: 'ok',
    nodes: ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'C1', 'C27', 'accident'],
    edges: [['L2', 'L1'], ['L1', 'accident']],
    cpds: {
      accident: { states: [0, 1], values: [[0.4], [0.6]], evidence: ['L1'], evidence_card: [2] },
      L1: { states: [0, 1], values: [[0.5], [0.5]] }
    },
    method: 'expert-prior',
    structure_source: 'expert-prior',
    sample_size: 30
  }
}

function makeRepositoryOptions(overrides = {}) {
  return {
    runPythonService: vi.fn(async () => buildSampleModelMetadata()),
    getDatasetSignature: vi.fn(() => 'sig-v1'),
    now: () => FIXED_NOW_MS,
    getAccidentsForBuild: vi.fn(() => [{ id: 1, accimapCauses: [1] }]),
    getCauseMap: vi.fn(() => ({})),
    ...overrides
  }
}

function setupTools(repository, runPythonService) {
  const registry = createToolRegistry()
  registerBnAgentTools(registry, {
    bnModelRepository: repository,
    runPythonService: runPythonService || (async () => { throw new Error('runPythonService not provided') })
  })
  return registry
}

const toolContext = { userId: 'user-1', sessionId: 'sess-1', runId: 'run-1' }

describe('bnModelRepository', () => {
  it('build calls bn_service.py with cmd:build and stores a handle bound to dataset signature', async () => {
    const options = makeRepositoryOptions()
    const repo = createBnModelRepository(options)
    const handle = await repo.build({ accidentIds: [1, 2], causeMapVersion: 'v1' })

    expect(handle).toBeTruthy()
    expect(typeof handle.handle).toBe('string')
    expect(options.runPythonService).toHaveBeenCalledTimes(1)
    const call = options.runPythonService.mock.calls[0]
    expect(call[0]).toBe('bn_service.py')
    expect(call[1].cmd).toBe('build')
    expect(Array.isArray(call[1].accidents)).toBe(true)
    expect(options.getDatasetSignature).toHaveBeenCalledTimes(1)

    const metadata = repo.getMetadata(handle.handle)
    expect(metadata.datasetSignature).toBe('sig-v1')
    expect(metadata.variables).toEqual(expect.arrayContaining(['L1', 'L2', 'accident']))
    expect(metadata.sampleSize).toBe(30)
    expect(metadata.rawModel).toBeUndefined()
  })

  it('expires a handle 30 minutes after build', async () => {
    let currentMs = FIXED_NOW_MS
    const options = makeRepositoryOptions({ now: () => currentMs })
    const repo = createBnModelRepository(options)
    const handle = await repo.build({ accidentIds: [1], causeMapVersion: 'v1' })

    currentMs += THIRTY_MINUTES_MS - 1
    expect(repo.resolve(handle.handle)).toBeTruthy()

    currentMs += 2
    expect(repo.resolve(handle.handle)).toBeNull()
  })

  it('rejects a handle after the dataset signature changes', async () => {
    let signature = 'sig-v1'
    const options = makeRepositoryOptions({ getDatasetSignature: () => signature })
    const repo = createBnModelRepository(options)
    const handle = await repo.build({ accidentIds: [1], causeMapVersion: 'v1' })
    expect(repo.resolve(handle.handle)).toBeTruthy()

    signature = 'sig-v2'
    expect(repo.resolve(handle.handle)).toBeNull()
  })

  it('resolve returns null for unknown handle', async () => {
    const repo = createBnModelRepository(makeRepositoryOptions())
    expect(repo.resolve('does-not-exist')).toBeNull()
  })
})

describe('bn agent tools', () => {
  it('registers bn_inference, bn_intervention, bn_mpe as research compute tools', () => {
    const repo = createBnModelRepository(makeRepositoryOptions())
    const registry = setupTools(repo)
    const names = registry.list().map((t) => t.name)
    expect(names).toContain('bn_inference')
    expect(names).toContain('bn_intervention')
    expect(names).toContain('bn_mpe')

    for (const name of ['bn_inference', 'bn_intervention', 'bn_mpe']) {
      const tool = registry.get(name)
      expect(tool.risk).toBe('compute')
      expect(tool.availability).toBe('research')
      expect(tool.execution.maxRetries).toBe(0)
    }
  })

  it('bn_inference maps args to { cmd:inference, model, evidence, query_vars } and returns research status', async () => {
    const inferenceMock = vi.fn(async () => ({ status: 'ok', posteriors: { accident: { 0: 0.3, 1: 0.7 } } }))
    const runPython = vi.fn(async (scriptName, payload) => {
      if (payload.cmd === 'build') return buildSampleModelMetadata()
      if (payload.cmd === 'inference') return inferenceMock(scriptName, payload)
      return {}
    })
    const repo = createBnModelRepository(makeRepositoryOptions({ runPythonService: runPython }))
    const registry = setupTools(repo, runPython)
    const built = await repo.build({ accidentIds: [1], causeMapVersion: 'v1' })

    const tool = registry.get('bn_inference')
    const result = await tool.handler(
      { modelHandle: built.handle, evidence: { L1: 1 }, queryVars: ['accident'] },
      toolContext
    )

    expect(result.status).toBe('success')
    expect(result.modelStatus.releaseStatus).toBe('research')
    expect(inferenceMock).toHaveBeenCalledTimes(1)
    const payload = inferenceMock.mock.calls[0][1]
    expect(payload.cmd).toBe('inference')
    expect(payload.model).toEqual(expect.objectContaining({ nodes: expect.any(Array) }))
    expect(payload.evidence).toEqual({ L1: 1 })
    expect(payload.query_vars).toEqual(['accident'])
    // ToolResult data must never include the raw model object
    expect(JSON.stringify(result.data)).not.toContain('cpds')
  })

  it('bn_inference returns unavailable when python service throws', async () => {
    const runPython = vi.fn(async (scriptName, payload) => {
      if (payload.cmd === 'build') return buildSampleModelMetadata()
      throw new Error('pgmpy missing')
    })
    const repo = createBnModelRepository(makeRepositoryOptions({ runPythonService: runPython }))
    const registry = setupTools(repo, runPython)
    const built = await repo.build({ accidentIds: [1], causeMapVersion: 'v1' })

    const tool = registry.get('bn_inference')
    const result = await tool.handler(
      { modelHandle: built.handle, evidence: { L1: 1 }, queryVars: ['accident'] },
      toolContext
    )
    expect(result.status).toBe('unavailable')
    expect(result.modelStatus).toBeNull()
  })

  it('bn_inference rejects unknown handle with unavailable', async () => {
    const repo = createBnModelRepository(makeRepositoryOptions())
    const registry = setupTools(repo)
    const tool = registry.get('bn_inference')
    const result = await tool.handler(
      { modelHandle: 'unknown', evidence: { L1: 1 }, queryVars: ['accident'] },
      toolContext
    )
    expect(result.status).toBe('unavailable')
  })

  it('bn_inference rejects query vars not present in model metadata', async () => {
    const repo = createBnModelRepository(makeRepositoryOptions())
    const registry = setupTools(repo)
    const built = await repo.build({ accidentIds: [1], causeMapVersion: 'v1' })

    const tool = registry.get('bn_inference')
    const result = await tool.handler(
      { modelHandle: built.handle, evidence: { L1: 1 }, queryVars: ['NOT_A_NODE'] },
      toolContext
    )
    expect(result.status).toBe('unavailable')
  })

  it('bn_intervention requires explicit action argument', async () => {
    const repo = createBnModelRepository(makeRepositoryOptions())
    const registry = setupTools(repo)
    const built = await repo.build({ accidentIds: [1], causeMapVersion: 'v1' })

    const tool = registry.get('bn_intervention')
    const result = await tool.handler(
      { modelHandle: built.handle, evidence: { L1: 1 }, queryVars: ['accident'] },
      toolContext
    )
    expect(result.status).toBe('unavailable')
  })

  it('bn_intervention maps action and query vars correctly', async () => {
    const interventionMock = vi.fn(async () => ({ status: 'ok', posteriors: { accident: { 0: 0.2, 1: 0.8 } } }))
    const runPython = vi.fn(async (scriptName, payload) => {
      if (payload.cmd === 'build') return buildSampleModelMetadata()
      if (payload.cmd === 'intervention') return interventionMock(scriptName, payload)
      return {}
    })
    const repo = createBnModelRepository(makeRepositoryOptions({ runPythonService: runPython }))
    const registry = setupTools(repo, runPython)
    const built = await repo.build({ accidentIds: [1], causeMapVersion: 'v1' })

    const tool = registry.get('bn_intervention')
    const result = await tool.handler(
      {
        modelHandle: built.handle,
        evidence: { L1: 1 },
        action: { variable: 'C1', value: 1 },
        queryVars: ['accident']
      },
      toolContext
    )
    expect(result.status).toBe('success')
    expect(result.modelStatus.releaseStatus).toBe('research')
    const payload = interventionMock.mock.calls[0][1]
    expect(payload.cmd).toBe('intervention')
    expect(payload.action).toEqual({ variable: 'C1', value: 1 })
    expect(payload.query_vars).toEqual(['accident'])
  })

  it('bn_mpe requires non-empty queryVars', async () => {
    const repo = createBnModelRepository(makeRepositoryOptions())
    const registry = setupTools(repo)
    const built = await repo.build({ accidentIds: [1], causeMapVersion: 'v1' })

    const tool = registry.get('bn_mpe')
    const result = await tool.handler(
      { modelHandle: built.handle, evidence: { L1: 1 }, queryVars: [] },
      toolContext
    )
    expect(result.status).toBe('unavailable')
  })

  it('bn_mpe maps queryVars to variables and returns research status', async () => {
    const mpeMock = vi.fn(async () => ({ status: 'ok', mpe: { accident: 1, L1: 1 } }))
    const runPython = vi.fn(async (scriptName, payload) => {
      if (payload.cmd === 'build') return buildSampleModelMetadata()
      if (payload.cmd === 'mpe') return mpeMock(scriptName, payload)
      return {}
    })
    const repo = createBnModelRepository(makeRepositoryOptions({ runPythonService: runPython }))
    const registry = setupTools(repo, runPython)
    const built = await repo.build({ accidentIds: [1], causeMapVersion: 'v1' })

    const tool = registry.get('bn_mpe')
    const result = await tool.handler(
      { modelHandle: built.handle, evidence: { L1: 1 }, queryVars: ['accident', 'L1'] },
      toolContext
    )
    expect(result.status).toBe('success')
    expect(result.modelStatus.releaseStatus).toBe('research')
    const payload = mpeMock.mock.calls[0][1]
    expect(payload.cmd).toBe('mpe')
    expect(payload.variables).toEqual(['accident', 'L1'])
  })
})
