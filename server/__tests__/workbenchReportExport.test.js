import AdmZip from 'adm-zip'
import { describe, expect, it } from 'vitest'
import { Router } from '../routes/router.js'
import registerWorkbench from '../routes/workbench.js'
import { createJobManager } from '../services/workbench/jobManager.js'
import { createWorkbenchReportDocx } from '../services/workbench/reportExport.js'

const bundle = {
  accident: { id: '28', accidentName: '反应釜超压爆炸事故', accidentType: '爆炸', occurredAt: '2024.06.01', equipment: '反应釜', deaths: 2, injuries: 3 },
  analysis: {
    status: 'research',
    source: 'node',
    severityIndex: 95,
    riskLevel: '重大风险',
    keyFactors: ['加热过快'],
    evidence: [{ id: 'case:28:直接原因', sourceRef: 'case:28', sourceField: '直接原因', text: '加热过快', caseIds: ['28'], validationStatus: 'research' }],
    limitations: ['尚无独立专家标注集。']
  },
  warning: {
    status: 'research',
    source: 'simulation',
    snapshot: {
      providerId: 'simulation-provider-v1', sourceType: 'simulation', scenarioId: 'normal', seed: 42,
      timestamp: '2026-07-13T00:00:00.000Z', quality: 'good',
      signals: [{ id: 'pressure', name: '关键设备压力', value: 1.2, unit: 'MPa', threshold: 1.8, thresholdSource: 'S4J 仿真场景配置 v1', status: 'normal' }]
    },
    events: [{ id: 1, severity: 'alarm', state: 'active', firstSeenAt: '2026-07-15T00:00:00.000Z', lastSeenAt: '2026-07-15T00:00:02.000Z', candidateNodes: [{ label: '设备故障' }], actions: [{ actionType: 'inspection', note: '已通知巡检' }] }],
    limitations: ['仿真数据不代表现场观测。']
  },
  trace: {
    status: 'research', source: 'node', method: 'accimap-statistical',
    accimapLayers: [
      { levelId: 6, levelLabel: '政府政策与预算', dataStatus: 'insufficient', nodes: [] },
      { levelId: 1, levelLabel: '设备与环境', dataStatus: 'available', nodes: [{ label: '设备故障', evidenceRefs: ['case:28:直接原因'], validationStatus: 'research' }] }
    ],
    graph: { nodes: [{ label: '加热过快', evidenceKind: 'case-field', caseIds: ['28'], evidenceRefs: ['case:28:直接原因'], validationStatus: 'research', sourceField: '直接原因' }], edges: [] },
    similarCases: [{ id: '5', name: '相似事故', score: 0.82, scoreKind: 'ranking-score', caseRef: 'case:5' }],
    limitations: ['未启用 BN 后验排序。']
  },
  prediction: {
    status: 'research', source: 'node', method: 'retrieval-weighted-empirical-distribution', sampleCount: 12,
    predictions: [{ accidentType: '爆炸', empiricalShare: 0.5, shareInterval: { lower: 0.25, upper: 0.75 }, intervalMethod: 'wilson', scoreKind: 'empirical-consequence-share', sampleCount: 6, evidenceRefs: ['case:5'] }],
    limitations: ['经验占比不代表未来发生概率。']
  },
  occurrenceRisk: { status: 'disabled', missing: ['normal-operation-samples', 'exposure-duration', 'prediction-window'], limitations: ['数据门槛不足。'] },
  deepVerification: { status: 'pending', source: 'python' },
  limitations: ['第一阶段结果用于事故复盘和研究级研判。'],
  historicalRisk: {
    sampleCount: 516,
    deaths: 842,
    injuries: 1204,
    accimapCoverage: { completeRate: 78.4, completeCount: 405 },
    accidentGradeInferenceCount: 12,
    riskDistribution: [{ level: '一般事故', count: 32 }, { level: '较大事故', count: 91 }],
    standardRiskDistribution: [{ level: '重大风险', count: 32 }, { level: '较大风险', count: 91 }]
  },
  meta: {
    datasetSignature: 'dataset:report', algorithmVersion: 'workbench-test', source: 'node', fallback: false,
    resultStatus: 'research',
    modelRecords: [{ id: 'accimap-trace', version: '1.0.0', releaseStatus: 'research' }],
    sourceRecords: [{ id: 'rasmussen-1997-accimap', title: 'Risk management in a dynamic society: a modelling problem', level: 'A', doi: '10.1016/S0925-7535(97)00052-0' }]
  }
}

describe('workbench DOCX report export', () => {
  it('creates a traceable report with statuses, sources, simulation and limitations', async () => {
    const buffer = await createWorkbenchReportDocx(bundle)
    const xml = new AdmZip(buffer).readAsText('word/document.xml')
    expect(buffer.subarray(0, 2).toString()).toBe('PK')
    for (const text of [
      'S4J 事故安全分析报告', '事故分析', '监测预警', '事故溯源', '后果预测',
      '仿真数据', '设备事故发生概率', 'disabled', '适用限制', 'workbench-test',
      'dataset:report', 'rasmussen-1997-accimap', '历史风险态势', '事故等级分布', '国务院令第493号', '标准风险（L×C）', '516', 'AcciMap 六层链路',
      '按真实层级达到至少 4 层',
      '政府政策与预算', '设备与环境', '预警事件与处置审计', '已通知巡检'
    ]) expect(xml).toContain(text)
    expect(xml).not.toContain('置信度：')
    expect(xml).not.toContain('权威分析')
  })

  it('reads the cached server bundle instead of accepting a frontend result body', async () => {
    const attachments = []
    const responses = []
    const router = new Router()
    registerWorkbench(router, {
      getAllAccidents: () => [{ id: 28 }],
      getDatasetSignature: () => 'dataset:report',
      sendJson: (_res, statusCode, payload) => responses.push({ statusCode, payload }),
      sendAttachment: (_res, filename, buffer) => attachments.push({ filename, buffer }),
      readJsonBody: async () => ({
        accidentId: '28', datasetSignature: 'dataset:report', algorithmVersion: 'workbench-test',
        bundle: { analysis: { severityIndex: 1 } }
      }),
      cache: {
        get: (input) => input.cacheType === 'workbench_deep_verification' ? { result: bundle } : null,
        set: () => null
      },
      algorithmVersion: 'workbench-test',
      baseJobs: createJobManager({ concurrency: 2 }),
      deepJobs: createJobManager({ concurrency: 1 }),
      buildReverseTrace: () => {},
      buildForwardPredict: () => {},
      runPythonService: () => {},
      createWorkbenchReportDocx
    })
    const url = new URL('http://localhost/api/workbench/report/docx')
    const match = router.resolve('POST', url.pathname)
    await match.handler({}, {}, url, match.params)

    expect(responses).toHaveLength(0)
    expect(attachments).toHaveLength(1)
    const xml = new AdmZip(attachments[0].buffer).readAsText('word/document.xml')
    expect(xml).toContain('95')
    expect(xml).not.toContain('严重程度索引：1')
  })

  it('uses neutral wording when no completed report bundle exists', async () => {
    const responses = []
    const router = new Router()
    registerWorkbench(router, {
      getAllAccidents: () => [{ id: 28 }],
      getDatasetSignature: () => 'dataset:report',
      sendJson: (_res, statusCode, payload) => responses.push({ statusCode, payload }),
      sendAttachment: () => {},
      readJsonBody: async () => ({ accidentId: '28' }),
      cache: { get: () => null, set: () => null },
      algorithmVersion: 'workbench-test',
      baseJobs: createJobManager({ concurrency: 2 }),
      deepJobs: createJobManager({ concurrency: 1 }),
      buildReverseTrace: () => {},
      buildForwardPredict: () => {},
      runPythonService: () => {},
      createWorkbenchReportDocx
    })
    const url = new URL('http://localhost/api/workbench/report/docx')
    const match = router.resolve('POST', url.pathname)
    await match.handler({}, {}, url, match.params)

    expect(responses.at(-1)).toEqual({
      statusCode: 409,
      payload: { message: '尚无可导出的已完成分析缓存，请先完成事故分析。' }
    })
  })
})
