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
      prediction: { status: 'research', method: 'retrieval-weighted-empirical-distribution' },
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
