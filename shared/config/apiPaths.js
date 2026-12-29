/**
 * S4J API 路径中央注册表（v1.2 C3 新增）
 *
 * 现状：三种路径风格并存——
 *   - 无前缀核心接口（/bootstrap, /health, /accidents/import, /bn/infer, /gnn/train ...）
 *   - /workbench/* 工作台主流程
 *   - /domains/special-gas/* 特种气体领域
 * 决策（C3）：保留现状风格不破坏既有契约，仅集中定义以便前后端一致引用、避免散落字符串。
 *
 * 使用约定：
 *   - 前端：`import { API_PATHS } from '@shared/config/apiPaths.js'`
 *   - 后端：`import { API_PATHS } from '../../shared/config/apiPaths.js'`
 *   - 含动态参数的路径用函数返回，避免拼接出错
 */

export const API_PATHS = Object.freeze({
  // === 核心接口（无前缀） ===
  core: {
    bootstrap: '/bootstrap',
    health: '/health',
    accidentsImport: '/accidents/import',
    reportsParse: '/reports/parse',
    riskPoints: '/risk-points',
    riskPointById: (id) => `/risk-points/${encodeURIComponent(id)}`,
    workspace: '/workspace',
    gnnExport: '/gnn/export',
    gnnDependencies: '/gnn/dependencies',
    gnnTrain: '/gnn/train',
    gnnRuns: '/gnn/runs',
    gnnRunById: (runId) => `/gnn/train/${encodeURIComponent(runId)}`,
    gnnSimilar: '/gnn/similar',
    bnInfer: '/bn/infer',
    bnIntervene: '/bn/intervene',
    sensorRefresh: '/sensor/refresh',
    validationSummary: '/validation/summary',
    lecConfig: '/lec/config',
    aiTrace: '/ai/trace',
    aiPredict: '/ai/predict',
    aiSolution: '/ai/solution',
    aiConfig: '/ai/config',
    traceReverse: '/trace/reverse',
    traceFullById: (id) => `/trace/full/${encodeURIComponent(id)}`,
    traceCacheClear: '/trace/cache/clear',
    predictForward: '/predict/forward',
    causalCounterfactual: '/causal/counterfactual',
    trendForecast: '/trend/forecast',
    semanticSimilarity: '/semantic/similarity'
  },

  // === 工作台主流程（/workbench/*） ===
  workbench: {
    prefix: '/workbench',
    overview: '/workbench/overview',
    accidents: '/workbench/accidents',
    trust: '/workbench/trust',
    analysis: '/workbench/analysis',
    analysisStatusById: (accidentId) =>
      `/workbench/analysis/${encodeURIComponent(String(accidentId))}/status`,
    telemetryCapabilities: '/workbench/telemetry/capabilities',
    telemetrySnapshot: '/workbench/telemetry/snapshot',
    telemetryHistory: '/workbench/telemetry/history',
    warnings: '/workbench/warnings',
    warningAck: (eventId) =>
      `/workbench/warnings/${encodeURIComponent(String(eventId))}/ack`,
    warningActions: (eventId) =>
      `/workbench/warnings/${encodeURIComponent(String(eventId))}/actions`,
    reportDocx: '/workbench/report/docx'
  },

  // === 特种气体领域（/domains/special-gas/*） ===
  specialGas: {
    prefix: '/domains/special-gas',
    materials: '/domains/special-gas/materials',
    equipmentTemplates: '/domains/special-gas/equipment-templates',
    scenarios: '/domains/special-gas/scenarios',
    telemetryReplay: '/domains/special-gas/telemetry/replay',
    analysisRuns: '/domains/special-gas/analysis-runs',
    analysisRunById: (runId) =>
      `/domains/special-gas/analysis-runs/${encodeURIComponent(runId)}`,
    runEvidence: (runId) =>
      `/domains/special-gas/analysis-runs/${encodeURIComponent(runId)}/evidence`,
    promoteRiskPoint: (runId) =>
      `/domains/special-gas/analysis-runs/${encodeURIComponent(runId)}/promote-risk-point`,
    promoteMeasure: (runId) =>
      `/domains/special-gas/analysis-runs/${encodeURIComponent(runId)}/promote-measure`,
    relatedCases: (runId) =>
      `/domains/special-gas/analysis-runs/${encodeURIComponent(runId)}/related-cases`,
    reportDocx: '/domains/special-gas/reports/docx'
  },

  measures: {
    list: '/measures',
    byId: (id) => `/measures/${encodeURIComponent(id)}`
  }
})

/**
 * 列出所有静态路径（用于路由注册/调试）
 * 不返回函数类型的动态路径
 */
export function listStaticPaths() {
  const result = []
  for (const [groupName, group] of Object.entries(API_PATHS)) {
    for (const [key, value] of Object.entries(group)) {
      if (typeof value === 'string') result.push({ group: groupName, key, path: value })
    }
  }
  return result
}
