import { describe, expect, it, vi } from 'vitest'
import { createToolRegistry } from '../services/agent/toolRegistry.js'
import { registerResearchAgentTools } from '../services/agent/tools/researchTools.js'

const RESEARCH_TOOL_NAMES = [
  'causal_counterfactual',
  'causal_structural_learning',
  'gnn_similar',
  'semantic_compare_texts',
  'trend_forecast'
]

function makeDeps(overrides = {}) {
  return {
    // 因果反事实：返回 SCM 成功路径
    runCausalCounterfactual: vi.fn(async () => ({
      status: 'ok',
      source: 'scm',
      method: 'twin-network',
      citation: 'Balke & Pearl 1994',
      baseline: { 0: 0.35, 1: 0.65 },
      intervened: { 0: 0.58, 1: 0.42 },
      baseline_risk: 0.65,
      intervened_risk: 0.42,
      reduction_pct: 35.38,
      variable: 'L2',
      observed_value: 1,
      counterfactual_value: 0,
      outcome: 'accident'
    })),
    // 因果结构学习：返回数据驱动成功路径
    runCausalStructuralLearning: vi.fn(async () => ({
      status: 'ok',
      source: 'scm',
      structure_source: 'data-driven',
      method: 'data-driven (PC ∩ GES, merged=5)',
      citation: { method: 'PC + GES', references: [] },
      nodes: [{ id: 'L1', label: 'L1' }, { id: 'L2', label: 'L2' }],
      edges: [{ from: 'L2', to: 'L1', type: 'directed', source: 'PC∩GES' }],
      limitations: ['因果发现基于观察数据的条件独立性检验，结果为马尔可夫等价类。'],
      sample_size: 250
    })),
    // GNN 相似检索：返回 GNN 成功路径
    runGnnSimilarSearch: vi.fn(async () => ({
      status: 'success',
      method: 'gnn-embedding',
      modelId: 'accimap-gnn',
      modelVersion: '1.0.0',
      items: [
        { accidentId: 30, score: 0.92, 事故名称: '类似事故 A' },
        { accidentId: 31, score: 0.88, 事故名称: '类似事故 B' }
      ],
      limitations: []
    })),
    resolveAccidentReference: vi.fn(() => ({
      accidents: [{ id: 28, 事故名称: '阀门泄漏事故' }],
      accident: { id: 28, 事故名称: '阀门泄漏事故', 事故类型: '泄漏' }
    })),
    // 语义比较：返回 SBERT 成功路径
    runSemanticCompare: vi.fn(async () => ({
      status: 'ok',
      matrix: [[0.92, 0.45], [0.31, 0.88]],
      model: 'paraphrase-multilingual-MiniLM-L12-v2'
    })),
    // 趋势预测：返回 ARIMA 成功路径
    runTrendForecast: vi.fn(async () => ({
      status: 'ok',
      trend_method: 'arima_auto',
      order: [1, 1, 1],
      holt_winters: [12.3, 13.1, 14.0],
      arima: [12.1, 13.0, 13.8],
      aic_arima: 42.5,
      adf_pvalue: 0.04,
      input_count: 8
    })),
    ...overrides
  }
}

function setupRegistry(deps) {
  const registry = createToolRegistry()
  registerResearchAgentTools(registry, deps)
  return registry
}

const toolContext = { userId: 'user-1', sessionId: 'sess-1', runId: 'run-1' }

describe('research agent tools registration', () => {
  it('registers all five research tools with research availability', () => {
    const registry = setupRegistry(makeDeps())
    const names = registry.list().map((t) => t.name)
    for (const name of RESEARCH_TOOL_NAMES) {
      expect(names).toContain(name)
    }
    const researchTools = registry.list().filter((t) => RESEARCH_TOOL_NAMES.includes(t.name))
    for (const tool of researchTools) {
      expect(tool.availability).toBe('research')
      expect(tool.risk).toBe('compute')
      expect(tool.egress).toBe('local-only')
    }
  })
})

describe('causal_counterfactual', () => {
  it('uses runCausalCounterfactual dep and returns research releaseStatus with limitations', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    const result = await registry.get('causal_counterfactual').handler({
      factualScenario: '阀门泄漏导致火灾',
      intervention: { variable: 'L2', value: 0, observedValue: 1 },
      outcomeQuery: 'accident',
      assumptions: ['L2 是直接原因层']
    }, toolContext)

    expect(deps.runCausalCounterfactual).toHaveBeenCalledTimes(1)
    expect(deps.runCausalCounterfactual).toHaveBeenCalledWith(
      expect.objectContaining({
        intervention: expect.objectContaining({ variable: 'L2', value: 0 }),
        outcomeQuery: 'accident'
      }),
      toolContext
    )
    expect(result.status).toBe('success')
    expect(result.modelStatus).toEqual(expect.objectContaining({ releaseStatus: 'research' }))
    expect(Array.isArray(result.limitations)).toBe(true)
    expect(result.limitations.length).toBeGreaterThan(0)
  })

  it('returns partial (not success) when service falls back to heuristic', async () => {
    const deps = makeDeps({
      runCausalCounterfactual: vi.fn(async () => ({
        status: 'ok',
        source: 'heuristic-fallback',
        method: 'twin-network',
        citation: 'Balke & Pearl 1994 (heuristic chain approximation)',
        baseline_risk: 0.65,
        intervened_risk: 0.5,
        reduction_pct: 23.08
      }))
    })
    const registry = setupRegistry(deps)
    const result = await registry.get('causal_counterfactual').handler({
      factualScenario: '阀门泄漏',
      intervention: { variable: 'L2', value: 0 },
      outcomeQuery: 'accident',
      assumptions: []
    }, toolContext)

    expect(result.status).toBe('partial')
    expect(result.modelStatus.releaseStatus).toBe('research')
    expect(result.limitations.length).toBeGreaterThan(0)
  })

  it('returns unavailable when dep throws or signals missing python deps', async () => {
    const deps = makeDeps({
      runCausalCounterfactual: vi.fn(async () => ({
        status: 'missing',
        modules: ['pgmpy']
      }))
    })
    const registry = setupRegistry(deps)
    const result = await registry.get('causal_counterfactual').handler({
      factualScenario: '阀门泄漏',
      intervention: { variable: 'L2', value: 0 },
      outcomeQuery: 'accident',
      assumptions: []
    }, toolContext)

    expect(result.status).toBe('unavailable')
    expect(result.error).not.toBeNull()
  })

  it('rejects input without intervention variable', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    const result = await registry.get('causal_counterfactual').handler({
      factualScenario: '阀门泄漏',
      intervention: { value: 0 },
      outcomeQuery: 'accident',
      assumptions: []
    }, toolContext)

    expect(result.status).toBe('unavailable')
    expect(deps.runCausalCounterfactual).not.toHaveBeenCalled()
  })
})

describe('causal_structural_learning', () => {
  it('uses runCausalStructuralLearning dep and returns research releaseStatus with limitations', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    const result = await registry.get('causal_structural_learning').handler({
      sampleSize: 250,
      method: 'pc_ges_intersection'
    }, toolContext)

    expect(deps.runCausalStructuralLearning).toHaveBeenCalledTimes(1)
    expect(deps.runCausalStructuralLearning).toHaveBeenCalledWith(
      expect.objectContaining({ sampleSize: 250, method: 'pc_ges_intersection' }),
      toolContext
    )
    expect(result.status).toBe('success')
    expect(result.modelStatus).toEqual(expect.objectContaining({ releaseStatus: 'research' }))
    expect(result.limitations.length).toBeGreaterThan(0)
  })

  it('returns partial when structure falls back to expert prior', async () => {
    const deps = makeDeps({
      runCausalStructuralLearning: vi.fn(async () => ({
        status: 'ok',
        source: 'scm',
        structure_source: 'expert-prior',
        method: 'expert-prior (sample size < 200)',
        citation: { method: 'PC + GES' },
        nodes: [{ id: 'L1', label: 'L1' }],
        edges: [{ from: 'L2', to: 'L1', type: 'directed' }],
        limitations: ['样本量不足，采用专家先验链式结构。'],
        sample_size: 50
      }))
    })
    const registry = setupRegistry(deps)
    const result = await registry.get('causal_structural_learning').handler({
      sampleSize: 50,
      method: 'pc_ges_intersection'
    }, toolContext)

    expect(result.status).toBe('partial')
    expect(result.modelStatus.releaseStatus).toBe('research')
  })

  it('returns unavailable when causal-learn deps are missing', async () => {
    const deps = makeDeps({
      runCausalStructuralLearning: vi.fn(async () => ({
        status: 'missing',
        modules: ['causallearn']
      }))
    })
    const registry = setupRegistry(deps)
    const result = await registry.get('causal_structural_learning').handler({
      sampleSize: 250,
      method: 'pc_ges_intersection'
    }, toolContext)

    expect(result.status).toBe('unavailable')
  })
})

describe('gnn_similar', () => {
  it('resolves accident server-side and uses runGnnSimilarSearch dep', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    const result = await registry.get('gnn_similar').handler({
      accidentId: 28,
      limit: 5
    }, toolContext)

    // LLM 只传入 accidentId，服务端解析事故
    expect(deps.resolveAccidentReference).toHaveBeenCalledWith(
      toolContext,
      expect.objectContaining({ accidentId: 28 })
    )
    expect(deps.runGnnSimilarSearch).toHaveBeenCalledTimes(1)
    expect(deps.runGnnSimilarSearch).toHaveBeenCalledWith(
      expect.objectContaining({ accidentId: 28, limit: 5 }),
      toolContext
    )
    expect(result.status).toBe('success')
    expect(result.modelStatus).toEqual(expect.objectContaining({ releaseStatus: 'research' }))
    expect(result.limitations.length).toBeGreaterThan(0)
  })

  it('returns partial when GNN falls back to BM25/heuristic retrieval', async () => {
    const deps = makeDeps({
      runGnnSimilarSearch: vi.fn(async () => ({
        status: 'partial',
        method: 'bm25+structured',
        items: [{ accidentId: 30, score: 0.7, 事故名称: '类似事故 A' }],
        limitations: ['GNN 模型不可用，已降级为 BM25+结构化特征检索。']
      }))
    })
    const registry = setupRegistry(deps)
    const result = await registry.get('gnn_similar').handler({
      accidentId: 28,
      limit: 5
    }, toolContext)

    expect(result.status).toBe('partial')
    expect(result.modelStatus.releaseStatus).toBe('research')
    expect(result.limitations.length).toBeGreaterThan(0)
  })

  it('rejects non-integer accidentId without calling GNN dep', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    const result = await registry.get('gnn_similar').handler({
      accidentId: 'abc',
      limit: 5
    }, toolContext)

    expect(result.status).toBe('unavailable')
    expect(deps.runGnnSimilarSearch).not.toHaveBeenCalled()
  })
})

describe('semantic_compare_texts', () => {
  it('uses runSemanticCompare dep and returns research releaseStatus with limitations', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    const result = await registry.get('semantic_compare_texts').handler({
      textsA: ['阀门泄漏导致火灾', '操作失误引发爆炸'],
      textsB: ['管道腐蚀泄漏', '阀门失效泄漏']
    }, toolContext)

    expect(deps.runSemanticCompare).toHaveBeenCalledTimes(1)
    expect(result.status).toBe('success')
    expect(result.modelStatus).toEqual(expect.objectContaining({ releaseStatus: 'research' }))
    expect(result.limitations.length).toBeGreaterThan(0)
  })

  it('caps each side at 20 texts and 4000 chars per text', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    // 25 条文本，其中混入超长文本
    const longText = 'x'.repeat(5000)
    const textsA = Array.from({ length: 25 }, (_, i) => (i === 0 ? longText : `文本 A${i}`))
    const textsB = Array.from({ length: 25 }, (_, i) => (i === 0 ? longText : `文本 B${i}`))

    const result = await registry.get('semantic_compare_texts').handler({
      textsA,
      textsB
    }, toolContext)

    expect(result.status).toBe('success')
    // 验证传给 dep 的文本被裁剪到 20 条且每条 ≤4000 字符
    const callArgs = deps.runSemanticCompare.mock.calls[0][0]
    expect(callArgs.textsA.length).toBe(20)
    expect(callArgs.textsB.length).toBe(20)
    for (const t of callArgs.textsA) expect(t.length).toBeLessThanOrEqual(4000)
    for (const t of callArgs.textsB) expect(t.length).toBeLessThanOrEqual(4000)
    // 应有限制说明发生了裁剪
    expect(result.limitations.length).toBeGreaterThan(0)
  })

  it('returns unavailable when SBERT deps are missing', async () => {
    const deps = makeDeps({
      runSemanticCompare: vi.fn(async () => ({
        status: 'missing',
        modules: ['sentence_transformers']
      }))
    })
    const registry = setupRegistry(deps)
    const result = await registry.get('semantic_compare_texts').handler({
      textsA: ['a'],
      textsB: ['b']
    }, toolContext)

    expect(result.status).toBe('unavailable')
  })
})

describe('trend_forecast', () => {
  it('uses runTrendForecast dep and returns research releaseStatus with limitations', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    const result = await registry.get('trend_forecast').handler({
      years: [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025],
      counts: [10, 12, 15, 11, 14, 13, 16, 18],
      steps: 3
    }, toolContext)

    expect(deps.runTrendForecast).toHaveBeenCalledTimes(1)
    expect(deps.runTrendForecast).toHaveBeenCalledWith(
      expect.objectContaining({ steps: 3 }),
      toolContext
    )
    expect(result.status).toBe('success')
    expect(result.modelStatus).toEqual(expect.objectContaining({ releaseStatus: 'research' }))
    expect(result.limitations.length).toBeGreaterThan(0)
  })

  it('returns partial when trend falls back to SMA', async () => {
    const deps = makeDeps({
      runTrendForecast: vi.fn(async () => ({
        status: 'ok',
        trend_method: 'sma_fallback',
        note: '样本量 5 <8，降级为简单移动平均',
        sma: [12.0, 12.0, 12.0],
        holt_winters: [],
        arima: [],
        input_count: 5
      }))
    })
    const registry = setupRegistry(deps)
    const result = await registry.get('trend_forecast').handler({
      years: [2020, 2021, 2022, 2023, 2024],
      counts: [10, 12, 11, 13, 14],
      steps: 3
    }, toolContext)

    expect(result.status).toBe('partial')
    expect(result.modelStatus.releaseStatus).toBe('research')
  })

  it('rejects unaligned years/counts', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    const result = await registry.get('trend_forecast').handler({
      years: [2020, 2021, 2022],
      counts: [10, 12],
      steps: 3
    }, toolContext)

    expect(result.status).toBe('unavailable')
    expect(deps.runTrendForecast).not.toHaveBeenCalled()
  })

  it('rejects fewer than 5 data points', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    const result = await registry.get('trend_forecast').handler({
      years: [2020, 2021, 2022, 2023],
      counts: [10, 12, 11, 13],
      steps: 3
    }, toolContext)

    expect(result.status).toBe('unavailable')
    expect(deps.runTrendForecast).not.toHaveBeenCalled()
  })

  it('rejects steps outside 1-10', async () => {
    const deps = makeDeps()
    const registry = setupRegistry(deps)
    const result = await registry.get('trend_forecast').handler({
      years: [2018, 2019, 2020, 2021, 2022],
      counts: [10, 12, 15, 11, 14],
      steps: 15
    }, toolContext)

    expect(result.status).toBe('unavailable')
    expect(deps.runTrendForecast).not.toHaveBeenCalled()
  })

  it('returns unavailable when statsmodels deps are missing', async () => {
    const deps = makeDeps({
      runTrendForecast: vi.fn(async () => ({
        status: 'missing',
        modules: ['statsmodels', 'pandas']
      }))
    })
    const registry = setupRegistry(deps)
    const result = await registry.get('trend_forecast').handler({
      years: [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025],
      counts: [10, 12, 15, 11, 14, 13, 16, 18],
      steps: 3
    }, toolContext)

    expect(result.status).toBe('unavailable')
  })
})
