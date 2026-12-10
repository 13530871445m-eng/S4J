import { buildEvidenceRecords } from './evidenceService.js'
import { traceAccident as defaultTraceAccident } from './traceEngine.js'
import { predictConsequences as defaultPredictConsequences } from './consequencePredictionEngine.js'
import { evaluateOccurrenceRisk as defaultEvaluateOccurrenceRisk } from './occurrenceRiskEngine.js'
import { createSimulationProvider } from './telemetry/simulationProvider.js'
import { getWorkbenchTrustRuntime } from './trustRuntime.js'
import { sanitizeWorkbenchText, workbenchRisk, WORKBENCH_ALGORITHM_VERSION } from './overview.js'
import { classifyCcpsSeverity, locateRiskMatrixPosition } from '../../../shared/services/riskAssessment.js'

function text(value) {
  return sanitizeWorkbenchText(value).trim()
}

function sanitizeResult(value) {
  if (Array.isArray(value)) return value.map(sanitizeResult)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, sanitizeResult(item)]))
  }
  return typeof value === 'string' ? sanitizeWorkbenchText(value) : value
}

function keyFactors(accident) {
  return [accident?.工艺设备, accident?.工艺操作, accident?.直接原因, accident?.间接原因]
    .flatMap((value) => text(value).split(/[；;。\n]+/))
    .map((item) => item.trim())
    .filter((item) => item.length >= 2 && !/建议|应当|应该|立即|必须/.test(item))
    .slice(0, 8)
}

function accidentDto(accident) {
  return {
    id: String(accident?.id ?? ''),
    accidentName: text(accident?.事故名称) || '未命名事故',
    accidentType: text(accident?.事故类型) || '未分类',
    occurredAt: text(accident?.时间 ?? accident?.发生时间),
    equipment: text(accident?.工艺设备),
    deaths: Number(accident?.死亡人数) || 0,
    injuries: Number(accident?.受伤人数) || 0
  }
}

function uniqueLimitations(...groups) {
  return [...new Set(groups.flat().map((item) => text(item)).filter(Boolean))]
}

function resultStatus(trace, prediction) {
  if (trace?.status === 'failed' || prediction?.status === 'failed') return 'partial'
  if (trace?.status === 'data-insufficient' || prediction?.status === 'data-insufficient') return 'partial'
  return 'research'
}

async function buildBundle(accident, dependencies = {}, deep = false) {
  if (!accident) throw new Error('事故记录不存在')
  const startedAt = Date.now()
  const accidents = Array.isArray(dependencies.accidents) ? dependencies.accidents : []
  const algorithmVersion = dependencies.algorithmVersion || WORKBENCH_ALGORITHM_VERSION
  const trustRuntime = getWorkbenchTrustRuntime()
  const sourceRegistry = dependencies.sourceRegistry || trustRuntime.sourceRegistry
  const modelRegistry = dependencies.modelRegistry || trustRuntime.modelRegistry
  const traceAccident = dependencies.traceAccident || defaultTraceAccident
  const predictConsequences = dependencies.predictConsequences || defaultPredictConsequences
  const evaluateOccurrenceRisk = dependencies.evaluateOccurrenceRisk || defaultEvaluateOccurrenceRisk
  const telemetryProvider = dependencies.telemetryProvider || createSimulationProvider({
    seed: dependencies.simulationSeed ?? 20260713
  })
  const runPythonService = deep ? dependencies.runPythonService : null
  const evidence = buildEvidenceRecords(accident, { algorithmVersion })

  const [trace, prediction, snapshot] = await Promise.all([
    traceAccident(accident, {
      accidents,
      modelRegistry,
      runPythonService,
      algorithmVersion
    }),
    predictConsequences(accident, {
      accidents,
      runPythonService,
      algorithmVersion
    }),
    telemetryProvider.readSnapshot({
      scenarioId: dependencies.simulationScenarioId || 'normal',
      tick: dependencies.simulationTick || 0
    })
  ])
  const safeTrace = sanitizeResult(trace)
  const safePrediction = sanitizeResult(prediction)
  const safeSnapshot = sanitizeResult(snapshot)
  const occurrenceRisk = evaluateOccurrenceRisk(dependencies.occurrenceRiskInput || {
    accidentCases: accidents
  })
  const severityIndex = workbenchRisk.score(accident)
  const riskLevel = workbenchRisk.level(severityIndex)
  // v1.2（C2）：CCPS 主评 + 矩阵定位
  // - 概率来源优先级：dependencies.riskMatrixProbability > occurrenceRisk.probability > 默认 0.5（Occasional）
  //   事故已发生，矩阵定位用于"同类风险未来重现"的研判展示；研究阶段用 0.5 作为中性占位，
  //   避免 occurrenceRisk 处于 disabled 时无法展示矩阵卡片。
  const ccpsAssessment = classifyCcpsSeverity(accident)
  const riskMatrixProbability = dependencies.riskMatrixProbability
    ?? occurrenceRisk?.probability
    ?? 0.5
  const matrixPosition = locateRiskMatrixPosition(riskMatrixProbability, ccpsAssessment.tier)
  const warningLimitations = ['当前为固定种子仿真数据，不代表现场观测或实时设备状态。']
  const limitations = uniqueLimitations(
    safeTrace.limitations,
    safePrediction.limitations,
    occurrenceRisk.limitations,
    warningLimitations,
    '第一阶段结果用于事故复盘、相似案例研究和后果研判；正式决策仍需专业人员复核。'
  )

  return {
    accident: accidentDto(accident),
    analysis: {
      status: 'research',
      source: 'node',
      severityIndex,
      riskLevel,
      riskColor: workbenchRisk.color(riskLevel),
      // v1.2（C2）：CCPS 主评卡片 + 矩阵定位卡片
      ccpsAssessment,
      matrixPosition,
      keyFactors: keyFactors(accident),
      evidence,
      algorithmVersion,
      limitations: ['当前严重程度索引用于工作台排序和复盘，不代表设备未来事故发生概率。']
    },
    warning: {
      status: 'research',
      source: 'simulation',
      mode: 'deterministic-simulation',
      snapshot: safeSnapshot,
      sensors: safeSnapshot.signals,
      reason: `仿真场景“${safeSnapshot.scenarioId}”，固定种子 ${safeSnapshot.seed}。`,
      algorithmVersion,
      limitations: warningLimitations
    },
    trace: {
      ...safeTrace,
      source: deep && safeTrace.retrieval?.status === 'research' ? 'python-assisted' : 'node',
      algorithmVersion
    },
    prediction: {
      ...safePrediction,
      source: deep && safePrediction.retrieval?.status === 'research' ? 'python-assisted' : 'node',
      algorithmVersion
    },
    occurrenceRisk,
    deepVerification: {
      status: deep ? (safeTrace.retrieval?.status === 'research' ? 'research' : 'partial') : 'pending',
      source: deep ? 'python-assisted' : 'python',
      message: deep
        ? '可用的 Python 语义检索分量已执行；模型验证状态保持独立展示。'
        : '基础结果已完成，可选 Python 语义检索任务排队中。'
    },
    limitations,
    meta: {
      datasetSignature: dependencies.datasetSignature || '',
      algorithmVersion,
      resultStatus: resultStatus(safeTrace, safePrediction),
      fallback: false,
      source: deep ? 'python-assisted' : 'node',
      modelRecords: modelRegistry.list(),
      sourceRecords: sourceRegistry.list(),
      elapsedMs: Date.now() - startedAt,
      computedAt: new Date().toISOString()
    }
  }
}

export function buildBaseBundle(accident, dependencies = {}) {
  return buildBundle(accident, dependencies, false)
}

export function buildDeepVerifiedBundle(_baseBundle, accident, dependencies = {}) {
  return buildBundle(accident, dependencies, true)
}
