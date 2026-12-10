import { getModuleVersion } from '@shared/config/versionRegistry.js'

// v1.2（C4）：版本号统一从 VERSION_REGISTRY 取
const FALLBACK_ALGORITHM_VERSION = getModuleVersion('workbenchFallback')

const DEFAULT_CALIBRATION = Object.freeze({
  qualified: false,
  status: 'unqualified',
  caseCount: 0,
  reason: '该本地降级结果未经过独立验证，不能替代服务端分析。'
})

function scoreFromLevel(level) {
  if (level === '重大风险') return 95
  if (level === '较大风险') return 78
  if (level === '一般风险') return 58
  return 32
}

function simulationSignals() {
  const templates = [
    ['关键设备温度', '℃', 72.4, 90],
    ['关键设备压力', 'MPa', 1.42, 1.8],
    ['可燃气体浓度', '%LEL', 8.6, 25]
  ]
  return templates.map(([name, unit, value, threshold], index) => ({
    id: `fallback-sensor-${index + 1}`,
    name,
    unit,
    value,
    threshold,
    thresholdSource: 'S4J 内置仿真阈值配置 v1',
    status: 'normal'
  }))
}

export function buildWorkbenchFallbackBundle(accident = {}, options = {}) {
  const id = String(accident.id ?? '')
  const riskLevel = accident.riskLevel || '一般风险'
  const calibration = { ...DEFAULT_CALIBRATION, ...(options.calibration || {}) }
  const algorithmVersion = options.algorithmVersion || FALLBACK_ALGORITHM_VERSION
  const eventNode = {
    id: `event:${id}`,
    label: accident.accidentType || accident.accidentName || '事故事件',
    type: 'event',
    evidenceKind: 'local-list-dto',
    evidenceRefs: [`case:${id}:事故类型`],
    sourceRef: `case:${id}`,
    caseIds: id ? [id] : [],
    sourceField: '事故类型',
    validationStatus: 'research',
    algorithmVersion
  }
  return {
    accident: {
      id,
      accidentName: accident.accidentName || '未命名事故',
      accidentType: accident.accidentType || '未分类',
      occurredAt: accident.occurredAt || '',
      equipment: accident.equipment || '',
      deaths: Number(accident.deaths) || 0,
      injuries: Number(accident.injuries) || 0
    },
    analysis: {
      status: 'research',
      source: 'local-fallback',
      severityIndex: scoreFromLevel(riskLevel),
      riskLevel,
      keyFactors: [accident.equipment, accident.accidentType].filter(Boolean),
      evidence: [{ id: `case:${id}:轻量事故列表`, evidenceKind: 'local-list-dto', sourceType: 'local-list', sourceRef: `case:${id}`, sourceField: '轻量事故列表', text: accident.accidentName || '', caseIds: id ? [id] : [], validationStatus: 'research' }],
      limitations: ['仅使用事故列表中的轻量字段，未读取完整事故报告。'],
      algorithmVersion
    },
    warning: {
      status: 'research',
      source: 'simulation',
      snapshot: {
        sourceType: 'simulation',
        scenarioId: 'normal',
        seed: 20260713,
        generatedAt: '2026-07-13T00:00:00.000Z',
        timestamp: '2026-07-13T00:00:00.000Z',
        quality: 'simulated',
        signals: simulationSignals()
      },
      limitations: ['固定种子仿真数据不代表现场观测，也不用于触发生产告警。'],
      algorithmVersion
    },
    trace: {
      status: 'research',
      source: 'local-fallback',
      method: 'accimap-statistical',
      graph: { nodes: [eventNode], edges: [] },
      similarCases: [],
      topDirectCauses: [],
      limitations: ['缺少服务端案例库，未执行相似检索与原因关联排序。'],
      algorithmVersion
    },
    prediction: {
      status: 'data-insufficient',
      source: 'local-fallback',
      sampleCount: 0,
      predictions: [],
      limitations: ['本地轻量列表没有足够样本，未计算历史后果经验占比。'],
      algorithmVersion
    },
    occurrenceRisk: {
      status: 'disabled',
      missing: ['normal-operation-samples', 'exposure-duration', 'prediction-window'],
      requirements: ['正常运行样本', '设备暴露时长', '明确预测时间窗'],
      limitations: ['缺少发生概率建模所需分母与时间窗，已禁用设备事故发生概率。']
    },
    limitations: [
      '当前为后端不可达时的本地研究级降级结果。',
      '固定种子仿真遥测不代表现场数据。',
      '所有结论需结合完整事故报告与专业人员复核。'
    ],
    deepVerification: {
      status: 'fallback',
      source: 'local-fallback',
      message: '后端不可用，未执行 Node/Python 正式分析。'
    },
    meta: {
      source: 'local-fallback',
      fallback: true,
      reason: 'backend-unavailable',
      algorithmVersion,
      datasetSignature: '',
      calibration,
      resultStatus: 'research',
      computedAt: new Date().toISOString()
    }
  }
}

export { DEFAULT_CALIBRATION, FALLBACK_ALGORITHM_VERSION }
