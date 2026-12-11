import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const bundleUrl = new URL('../services/workbench/analysisBundle.js', import.meta.url)
const graphUrl = new URL('../services/workbench/causalGraph.js', import.meta.url)
const telemetryUrl = new URL('../services/workbench/telemetry/simulationProvider.js', import.meta.url)

const accident = {
  id: 28,
  事故名称: '反应釜超压爆炸事故',
  事故类型: '爆炸',
  时间: '2024.06.01',
  工艺设备: '反应釜',
  工艺操作: '升温',
  直接原因: '加热过快；安全阀失效；超压后物料喷出',
  间接原因: '培训不到位；隐患排查流于形式；应急处置建议立即停炉',
  死亡人数: 2,
  受伤人数: 3,
  accimapCauses: [29, 15],
  D: 360
}

const similarAccident = {
  id: 29,
  事故名称: '反应釜安全阀失效爆炸事故',
  事故类型: '爆炸',
  时间: '2023.02.01',
  工艺设备: '反应釜',
  工艺操作: '升温',
  直接原因: '安全阀失效',
  间接原因: '隐患排查不到位',
  死亡人数: 1,
  受伤人数: 2,
  accimapCauses: [29, 13],
  D: 300
}

describe('workbench analysis bundle', () => {
  it('provides dedicated bundle, graph and telemetry services', () => {
    expect(existsSync(fileURLToPath(bundleUrl))).toBe(true)
    expect(existsSync(fileURLToPath(graphUrl))).toBe(true)
    expect(existsSync(fileURLToPath(telemetryUrl))).toBe(true)
  })

  it('returns evidence-gated results, simulation provenance and occurrence-risk gate', async () => {
    const { buildBaseBundle } = await import(bundleUrl.href)
    const result = await buildBaseBundle(accident, {
      accidents: [accident, similarAccident],
      datasetSignature: 'dataset:bundle',
      algorithmVersion: 'workbench-test',
      simulationSeed: 20260713,
      simulationScenarioId: 'slow-degradation'
    })

    expect(result).toMatchObject({
      accident: { id: '28', accidentType: '爆炸' },
      analysis: { status: 'research', source: 'node' },
      warning: {
        source: 'simulation',
        snapshot: {
          sourceType: 'simulation',
          scenarioId: 'slow-degradation',
          seed: 20260713
        }
      },
      trace: { status: 'research', method: 'accimap-statistical' },
      prediction: { status: 'research', method: 'retrieval-empirical-distribution' },
      occurrenceRisk: { status: 'disabled' },
      deepVerification: { status: 'pending', source: 'python' },
      meta: {
        datasetSignature: 'dataset:bundle',
        algorithmVersion: 'workbench-test',
        fallback: false,
        source: 'node',
        resultStatus: expect.stringMatching(/research|partial/),
        modelRecords: expect.any(Array),
        sourceRecords: expect.any(Array)
      },
      limitations: expect.any(Array)
    })
    expect(result.analysis.evidence.every((item) => item.sourceRef)).toBe(true)
    // v1.2（C2）：CCPS 主评 + 矩阵定位双卡片必须存在且结构完整
    expect(result.analysis.ccpsAssessment).toMatchObject({
      tier: expect.any(Number),
      label: expect.any(String),
      score: expect.any(Number),
      color: expect.any(String),
      breakdown: expect.objectContaining({
        deaths: expect.any(Number),
        injuries: expect.any(Number),
        loss: expect.any(Number)
      })
    })
    expect(result.analysis.matrixPosition).toMatchObject({
      rowId: expect.any(Number),
      colId: expect.any(Number),
      level: expect.any(String),
      band: expect.any(String),
      riskScore: expect.any(Number)
    })
    // 事故死亡 2 / 受伤 3 → CCPS MARGINAL (tier 2)
    expect(result.analysis.ccpsAssessment.tier).toBe(2)
    expect(result.trace.graph.nodes.every((node) => node.evidenceRefs?.length > 0)).toBe(true)
    expect(result.trace.accimapLayers).toHaveLength(6)
    expect(result.trace.accimapLayers[5].nodes).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: '设备故障' })
    ]))
    expect(result.warning.snapshot.signals.every((signal) => signal.thresholdSource)).toBe(true)
    expect(JSON.stringify(result)).not.toMatch(/"confidence"|demo-sensor-mapping|演示传感器|未来发生概率/)
  })

  it('returns the selected accident before similar-case retrieval and scores the corpus once', async () => {
    const { buildImmediateBundle, buildBaseBundle } = await import(bundleUrl.href)
    const immediate = await buildImmediateBundle(accident, {
      accidents: [accident, similarAccident],
      datasetSignature: 'dataset:bundle',
      algorithmVersion: 'workbench-test'
    })
    expect(immediate.prediction.status).toBe('pending')
    expect(immediate.trace.similarCases).toEqual([])
    expect(immediate.trace.graph.nodes.length).toBeGreaterThan(0)
    expect(immediate.analysis.evidence.length).toBeGreaterThan(0)
    expect(immediate.deepVerification.message).toContain('相似案例检索排队中')

    let calls = 0
    const retrieval = {
      status: 'partial',
      method: 'bm25+structured',
      scoreKind: 'ranking-score',
      items: [{
        id: '29',
        name: similarAccident.事故名称,
        accidentType: '爆炸',
        score: 0.82,
        components: { bm25: 0.7, sbert: 0, structured: 0.9 },
        rank: 1
      }],
      limitations: []
    }
    const shared = await buildBaseBundle(accident, {
      accidents: [accident, similarAccident],
      algorithmVersion: 'workbench-test',
      retrieveSimilarCases: async () => {
        calls += 1
        return retrieval
      }
    })
    expect(calls).toBe(1)
    expect(shared.trace.similarCases.map((item) => item.id)).toEqual(['29'])
    expect(shared.prediction.predictions[0]).toMatchObject({
      accidentType: '爆炸',
      observedOutcomes: { deaths: { min: 1, max: 1 } },
      mainFactors: { equipment: [expect.objectContaining({ value: '反应釜' })] },
      typicalCases: [expect.objectContaining({ id: '29' })]
    })
  })

  it('reuses the base analysis, warning and occurrence risk while rerunning semantic retrieval', async () => {
    const { buildBaseBundle, buildDeepVerifiedBundle } = await import(bundleUrl.href)
    let riskCalls = 0
    let snapshotCalls = 0
    const evaluateOccurrenceRisk = () => {
      riskCalls += 1
      return { status: 'disabled', limitations: ['发生概率未启用。'], modelId: 'occurrence-risk' }
    }
    const telemetryProvider = {
      readSnapshot: async () => {
        snapshotCalls += 1
        return { scenarioId: 'normal', seed: 1, signals: [], sourceType: 'simulation' }
      }
    }
    const baseRetrieval = {
      status: 'partial',
      method: 'bm25+structured',
      scoreKind: 'ranking-score',
      items: [{ id: '29', name: '反应釜安全阀失效爆炸事故', accidentType: '爆炸', score: 0.4, rank: 1 }],
      limitations: ['SBERT 服务未启用，当前排序仅使用 BM25 和结构化特征。']
    }
    const base = await buildBaseBundle(accident, {
      accidents: [accident, similarAccident],
      algorithmVersion: 'workbench-test',
      datasetSignature: 'dataset:bundle',
      evaluateOccurrenceRisk,
      telemetryProvider,
      retrieveSimilarCases: async (_query, _accidents, options) => {
        expect(options.runPythonService).toBeNull()
        return baseRetrieval
      }
    })
    const riskCallsAfterBase = riskCalls
    const snapshotCallsAfterBase = snapshotCalls

    let deepRetrievals = 0
    const runPythonService = () => ({ embeddings: [] })
    const deep = await buildDeepVerifiedBundle(base, accident, {
      accidents: [accident, similarAccident],
      algorithmVersion: 'workbench-test',
      evaluateOccurrenceRisk,
      telemetryProvider,
      runPythonService,
      retrieveSimilarCases: async (_query, _accidents, options) => {
        deepRetrievals += 1
        expect(options.runPythonService).toBe(runPythonService)
        return {
          status: 'research',
          method: 'bm25+sbert+structured',
          scoreKind: 'ranking-score',
          items: [{ id: '29', name: '反应釜安全阀失效爆炸事故', accidentType: '爆炸', score: 0.91, rank: 1 }],
          limitations: []
        }
      }
    })

    expect(deepRetrievals).toBe(1)
    expect(riskCalls).toBe(riskCallsAfterBase)
    expect(snapshotCalls).toBe(snapshotCallsAfterBase)
    expect(deep.analysis).toEqual(base.analysis)
    expect(deep.warning).toEqual(base.warning)
    expect(deep.occurrenceRisk).toEqual(base.occurrenceRisk)
    expect(deep.accident).toEqual(base.accident)
    expect(deep.trace).toMatchObject({ source: 'python-assisted', retrieval: { status: 'research' } })
    expect(deep.prediction).toMatchObject({
      source: 'python-assisted',
      retrieval: { method: 'bm25+sbert+structured' }
    })
    expect(deep.deepVerification.status).toBe('research')
  })
})

describe('workbench causal graph and telemetry mapping', () => {
  it('keeps facts bounded and telemetry independent from accident type', async () => {
    const { buildCausalGraph } = await import(graphUrl.href)
    const { createSimulationProvider } = await import(telemetryUrl.href)
    const graph = buildCausalGraph(accident, { algorithmVersion: 'workbench-test' })
    const provider = createSimulationProvider({ seed: 17 })
    const explosion = await provider.readSnapshot({ scenarioId: 'normal', tick: 0, accidentType: '爆炸' })
    const leak = await provider.readSnapshot({ scenarioId: 'normal', tick: 0, accidentType: '泄漏' })

    expect(graph.nodes.length).toBeLessThanOrEqual(25)
    expect(graph.edges.length).toBeLessThanOrEqual(40)
    expect(graph.nodes.every((node) => node.evidenceKind && node.sourceField && node.evidenceRefs.length > 0)).toBe(true)
    expect(graph.nodes.some((node) => String(node.label).includes('立即停炉'))).toBe(false)
    expect(explosion).toEqual(leak)
  })
})
