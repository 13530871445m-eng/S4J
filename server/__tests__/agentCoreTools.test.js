import { describe, expect, it, vi } from 'vitest'
import { createToolRegistry } from '../services/agent/toolRegistry.js'
import { registerCoreAgentTools } from '../services/agent/tools/index.js'

function makeDeps(overrides = {}) {
  return {
    getAllAccidents: vi.fn(() => []),
    resolveAccidentReference: vi.fn(() => ({ accidents: [], accident: null })),
    buildBaseBundle: vi.fn(async () => ({ accident: { id: 28 }, summary: 'base' })),
    buildDeepVerifiedBundle: vi.fn(async () => ({ accident: { id: 28 }, summary: 'deep' })),
    buildFullTrace: vi.fn(async () => ({ accidentId: 28, layers: [], evidence: [] })),
    buildReverseTrace: vi.fn(async () => ({ layers: [], evidence: [] })),
    retrieveSimilarCases: vi.fn(async () => ({ items: [{ accidentId: 30, score: 0.85 }], summary: '相似' })),
    evaluateScenarioTrace: vi.fn(async () => ({ result: 'trace', confidence: null })),
    evaluateScenarioWarning: vi.fn(async () => ({ result: 'warning', confidence: null })),
    evaluateScenarioBarrier: vi.fn(async () => ({ result: 'barrier', confidence: null })),
    getScenarioCatalog: vi.fn(() => ({ types: [], inputs: {} })),
    getWorkbenchTrustRuntime: vi.fn(() => ({
      sourceRegistry: [{ id: 'source-1', name: '事故库', status: 'qualified' }],
      modelRegistry: [{ id: 'accimap-trace', name: 'AcciMap 追溯', releaseStatus: 'research' }]
    })),
    getTelemetryCapabilities: vi.fn(() => ({ providers: [], simulation: true })),
    getTelemetrySnapshot: vi.fn(() => ({ timestamp: '2026-08-03T00:00:00Z', sensors: [], simulation: true })),
    listWarningEvents: vi.fn(() => []),
    ...overrides
  }
}

function setupRegistry(deps) {
  const registry = createToolRegistry()
  registerCoreAgentTools(registry, deps)
  return registry
}

const toolContext = { userId: 'user-1', sessionId: 'sess-1', runId: 'run-1' }

describe('core agent tools', () => {
  it('registers all production core tools with correct names and permissions', () => {
    const registry = setupRegistry(makeDeps())
    const names = registry.list().map((t) => t.name)
    expect(names).toContain('accident_get')
    expect(names).toContain('accident_search')
    expect(names).toContain('workbench_overview')
    expect(names).toContain('workbench_analyze')
    expect(names).toContain('workbench_analysis_status')
    expect(names).toContain('trace_full')
    expect(names).toContain('trace_reverse')
    expect(names).toContain('retrieve_similar_cases')
    expect(names).toContain('scenario_catalog')
    expect(names).toContain('scenario_trace_evaluate')
    expect(names).toContain('scenario_warning_evaluate')
    expect(names).toContain('scenario_barrier_evaluate')
    expect(names).toContain('trust_catalog')
    expect(names).toContain('telemetry_capabilities')
    expect(names).toContain('telemetry_snapshot')
    expect(names).toContain('warnings_list')
  })

  it('accident_get resolves an accident by id and returns evidence refs', async () => {
    const deps = makeDeps({
      getAllAccidents: vi.fn(() => [{ id: 28, 事故名称: '阀门泄漏事故', 直接原因: '阀门失效' }]),
      resolveAccidentReference: vi.fn(() => ({ accidents: [{ id: 28, 事故名称: '阀门泄漏事故', 直接原因: '阀门失效' }], accident: { id: 28, 事故名称: '阀门泄漏事故', 直接原因: '阀门失效' } }))
    })
    const registry = setupRegistry(deps)
    const tool = registry.get('accident_get')
    const result = await tool.handler({ accidentId: 28 }, toolContext)
    expect(result.status).toBe('success')
    expect(result.data.accidentId).toBe(28)
    expect(result.evidenceRefs).toContain('case:28:事故名称')
    expect(deps.resolveAccidentReference).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ accidentId: 28 }))
  })

  it('accident_search limits results to 20 and returns evidence refs', async () => {
    const accidents = Array.from({ length: 25 }, (_, i) => ({ id: i + 1, 事故名称: `事故 ${i + 1}`, 事故类型: '火灾' }))
    const deps = makeDeps({
      getAllAccidents: vi.fn(() => accidents)
    })
    const registry = setupRegistry(deps)
    const tool = registry.get('accident_search')
    const result = await tool.handler({ keyword: '火灾', limit: 20 }, toolContext)
    expect(result.status).toBe('success')
    expect(result.data.items.length).toBeLessThanOrEqual(20)
    expect(result.evidenceRefs.length).toBeGreaterThan(0)
  })

  it('workbench_analyze calls buildBaseBundle or buildDeepVerifiedBundle based on depth', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    const accident = { id: 28, 事故名称: '测试' }
    deps.resolveAccidentReference = vi.fn(() => ({ accidents: [accident], accident }))

    const baseResult = await registry.get('workbench_analyze').handler({ accidentId: 28, depth: 'base' }, toolContext)
    expect(baseResult.status).toBe('success')
    expect(deps.buildBaseBundle).toHaveBeenCalledTimes(1)
    expect(deps.buildDeepVerifiedBundle).not.toHaveBeenCalled()

    deps.resolveAccidentReference = vi.fn(() => ({ accidents: [accident], accident }))
    const deepResult = await registry.get('workbench_analyze').handler({ accidentId: 28, depth: 'deep' }, toolContext)
    expect(deepResult.status).toBe('success')
    expect(deps.buildDeepVerifiedBundle).toHaveBeenCalledTimes(1)
  })

  it('trace_full calls buildFullTrace with the accident id', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    const result = await registry.get('trace_full').handler({ accidentId: 28 }, toolContext)
    expect(result.status).toBe('success')
    expect(deps.buildFullTrace).toHaveBeenCalledWith(expect.objectContaining({ accidentId: 28 }), expect.anything())
  })

  it('retrieve_similar_cases returns evidence refs from similar cases', async () => {
    const deps = makeDeps({
      retrieveSimilarCases: vi.fn(async () => ({
        items: [
          { accidentId: 30, score: 0.9, 事故名称: '类似事故 A' },
          { accidentId: 31, score: 0.8, 事故名称: '类似事故 B' }
        ],
        summary: '找到 2 条相似案例'
      }))
    })
    const registry = setupRegistry(deps)
    const result = await registry.get('retrieve_similar_cases').handler({ accidentId: 28, limit: 5 }, toolContext)
    expect(result.status).toBe('success')
    expect(result.evidenceRefs).toContain('case:30:事故名称')
    expect(result.evidenceRefs).toContain('case:31:事故名称')
  })

  it('scenario_barrier_evaluate calls the barrier evaluator', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    const result = await registry.get('scenario_barrier_evaluate').handler({
      scenarioType: 'fire',
      inputs: { source: 'tank', target: 'worker' }
    }, toolContext)
    expect(result.status).toBe('success')
    expect(deps.evaluateScenarioBarrier).toHaveBeenCalledTimes(1)
  })

  it('trust_catalog returns sources and models without inventing confidence', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    const result = await registry.get('trust_catalog').handler({}, toolContext)
    expect(result.status).toBe('success')
    expect(result.data.sources).toBeDefined()
    expect(result.data.models).toBeDefined()
    expect(result.data.models[0].releaseStatus).toBe('research')
    expect(result.data.confidence).toBeUndefined()
  })

  it('telemetry_snapshot preserves simulation labels', async () => {
    const deps = makeDeps({
      getTelemetrySnapshot: vi.fn(() => ({ timestamp: '2026-08-03T00:00:00Z', sensors: [{ id: 's1', value: 42 }], simulation: true }))
    })
    const registry = setupRegistry(deps)
    const result = await registry.get('telemetry_snapshot').handler({}, toolContext)
    expect(result.status).toBe('success')
    expect(result.data.simulation).toBe(true)
    expect(result.limitations).toContain('simulation-data')
  })

  it('warnings_list returns warning events', async () => {
    const deps = makeDeps({
      listWarningEvents: vi.fn(() => [{ id: 1, level: 'warning', message: '压力超限' }])
    })
    const registry = setupRegistry(deps)
    const result = await registry.get('warnings_list').handler({}, toolContext)
    expect(result.status).toBe('success')
    expect(result.data.items).toHaveLength(1)
  })

  it('all core tools have read or compute risk and proper permissions', () => {
    const registry = setupRegistry(makeDeps())
    for (const tool of registry.list()) {
      expect(['read', 'compute']).toContain(tool.risk)
      expect(tool.permission).toMatch(/^(workbench\.read|analysis\.run|monitor\.read)$/)
      expect(tool.availability).toBe('production')
      expect(tool.egress).toBe('local-only')
    }
  })

  it('returns unavailable when a dependency throws', async () => {
    const deps = makeDeps({
      buildFullTrace: vi.fn(async () => { throw new Error('Python 不可用') })
    })
    const registry = setupRegistry(deps)
    const result = await registry.get('trace_full').handler({ accidentId: 28 }, toolContext)
    expect(result.status).toBe('unavailable')
    expect(result.error).toBeTruthy()
    expect(result.limitations.length).toBeGreaterThan(0)
  })
})
