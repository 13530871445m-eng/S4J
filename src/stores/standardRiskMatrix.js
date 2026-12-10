import { normalizeText, toSafeNumber, parseEconomicLoss } from '@shared/utils/dataFormat.js'
import { calculateCFromAccident as calculateCFromAccidentV2 } from '@/services/severity/lecSeverity'
import { ALGO_MODE } from '@shared/config/algorithmConfig.js'

export const L_SCALE = [
  { label: '完全可以预料', value: 10 },
  { label: '相当可能', value: 6 },
  { label: '可能但不经常', value: 3 },
  { label: '可能性小', value: 1 },
  { label: '很不可能', value: 0.5 },
  { label: '极不可能', value: 0.2 },
  { label: '实际不可能', value: 0.1 }
]

export const E_SCALE = [
  { label: '连续暴露', value: 10 },
  { label: '每天工作时间内暴露', value: 6 },
  { label: '每周一次或偶然暴露', value: 3 },
  { label: '每月一次暴露', value: 2 },
  { label: '每年几次暴露', value: 1 },
  { label: '非常罕见暴露', value: 0.5 }
]

export const C_SCALE = [
  { label: '大灾难多人死亡', value: 100 },
  { label: '灾难数人死亡', value: 40 },
  { label: '非常严重一人死亡', value: 15 },
  { label: '严重重伤', value: 7 },
  { label: '重大轻伤', value: 3 },
  { label: '引人注目需要救护', value: 1 }
]

const DEFAULT_L_SCALE = L_SCALE.map((item) => ({ ...item }))
const DEFAULT_E_SCALE = E_SCALE.map((item) => ({ ...item }))
const DEFAULT_C_SCALE = C_SCALE.map((item) => ({ ...item }))

export const STANDARD_RISK_LEVELS = {
  red: { level: '红', label: '重大风险', controlLevel: '公司级', color: '#d32f2f', minD: 320 },
  orange: { level: '橙', label: '较大风险', controlLevel: '厂级', color: '#f57c00', minD: 160 },
  yellow: { level: '黄', label: '一般风险', controlLevel: '车间级', color: '#fbc02d', minD: 70 },
  blue: { level: '蓝', label: '低风险', controlLevel: '班组级', color: '#1976d2', minD: 0 }
}

const ACCIMAP_LEVEL_WEIGHT = {
  6: 1.25,
  5: 1.15,
  4: 1.05,
  3: 1,
  2: 0.9,
  1: 0.8
}

const BARRIER_LEVEL_MAP = {
  engineering: [1, 2, 3],
  training: [2, 3, 4],
  management: [4, 5, 6],
  generic: [1, 2, 3, 4, 5, 6]
}

const INITIAL_RISK_VALUE_BY_LEVEL = {
  红: 100,
  橙: 75,
  黄: 45,
  蓝: 20
}

const RESIDUAL_LEVEL_META = [
  { level: '红', label: '重大残余风险', color: '#d32f2f', controlLevel: '公司级', min: 80 },
  { level: '橙', label: '较大残余风险', color: '#f57c00', controlLevel: '厂级', min: 55 },
  { level: '黄', label: '一般残余风险', color: '#fbc02d', controlLevel: '车间级', min: 30 },
  { level: '蓝', label: '低残余风险', color: '#1976d2', controlLevel: '班组级', min: 0 }
]

const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value))

const toFiniteNumber = (value, fallback = 0) => {
  const next = Number(value)
  return Number.isFinite(next) ? next : fallback
}

const toPercent = (value) => Math.round(clamp(value, 0, 1) * 100)

const getThreatSource = (records = [], fallback = 'unmatched') => {
  if (!Array.isArray(records) || records.length === 0) return fallback
  if (records.some((record) => record?.source === 'inferred')) return 'accimap-inferred'
  return fallback
}

const normalizeThreatRecords = (records = []) => (
  Array.isArray(records) ? records : []
).filter((record) => record?.num && record?.levelId)
  .sort((a, b) => b.levelId - a.levelId || a.num - b.num)
  .map((record, index) => ({
    causeNum: Number(record.num),
    levelId: Number(record.levelId),
    label: record.label || `L${record.levelId}-${record.num}`,
    confidence: clamp(toFiniteNumber(record.confidence, 0.7)),
    order: index
  }))

const getBarrierOwners = (riskPoint = {}) => {
  const owners = []
  if (normalizeText(riskPoint.workshopResponsible)) owners.push(normalizeText(riskPoint.workshopResponsible))
  if (normalizeText(riskPoint.teamResponsible)) owners.push(normalizeText(riskPoint.teamResponsible))
  return owners
}

const getBarrierHealthScore = (riskPoint = {}, sourceField = '') => {
  let score = 0.2
  if (normalizeText(riskPoint[sourceField])) score += 0.5
  if (normalizeText(riskPoint.workshopResponsible)) score += 0.15
  if (normalizeText(riskPoint.teamResponsible)) score += 0.1
  if (normalizeText(riskPoint.workshopResponsible) && normalizeText(riskPoint.teamResponsible)) score += 0.05
  return Number(clamp(score, 0.05, 0.95).toFixed(4))
}

const createBarrierNode = (riskPoint, type, sourceField, label) => {
  const healthScore = getBarrierHealthScore(riskPoint, sourceField)
  return {
    id: `${riskPoint.id || normalizeText(riskPoint.name) || 'risk-point'}-${type}`,
    type,
    label,
    sourceField,
    healthScore,
    failureProbability: Number((1 - healthScore).toFixed(4)),
    owner: getBarrierOwners(riskPoint),
    mappedThreatLevels: [...BARRIER_LEVEL_MAP[type]]
  }
}

const buildPreventiveBarriers = (riskPoint = {}) => {
  const barriers = []

  if (normalizeText(riskPoint.engineeringMeasure)) {
    barriers.push(createBarrierNode(riskPoint, 'engineering', 'engineeringMeasure', normalizeText(riskPoint.engineeringMeasure)))
  }
  if (normalizeText(riskPoint.managementMeasure)) {
    barriers.push(createBarrierNode(riskPoint, 'management', 'managementMeasure', normalizeText(riskPoint.managementMeasure)))
  }
  if (normalizeText(riskPoint.trainingMeasure)) {
    barriers.push(createBarrierNode(riskPoint, 'training', 'trainingMeasure', normalizeText(riskPoint.trainingMeasure)))
  }
  if (barriers.length === 0 && normalizeText(riskPoint.measures)) {
    barriers.push(createBarrierNode(riskPoint, 'generic', 'measures', normalizeText(riskPoint.measures)))
  }

  return barriers
}

export function getResidualRiskLevelMeta(value = 0) {
  return RESIDUAL_LEVEL_META.find((item) => value >= item.min) || RESIDUAL_LEVEL_META[RESIDUAL_LEVEL_META.length - 1]
}

export function getInitialRiskValue(riskPoint = {}) {
  const byLevel = INITIAL_RISK_VALUE_BY_LEVEL[riskPoint.level]
  if (typeof byLevel === 'number') return byLevel

  const d = toFiniteNumber(riskPoint.D, 0)
  if (d >= 320) return 100
  if (d >= 160) return 75
  if (d >= 70) return 45
  return 20
}

export function calculateThreatProbabilityFromRecords(records = []) {
  const normalized = normalizeThreatRecords(records)
  if (normalized.length === 0) return null

  const weighted = normalized.reduce((sum, record) => {
    return sum + ((ACCIMAP_LEVEL_WEIGHT[record.levelId] || 1) * record.confidence)
  }, 0)
  const maxPossible = normalized.reduce((sum, record) => sum + (ACCIMAP_LEVEL_WEIGHT[record.levelId] || 1), 0)
  if (!maxPossible) return null
  return Number(clamp(weighted / maxPossible, 0, 1).toFixed(4))
}

export function calculateBowtieLeftModel({
  riskPoint = {},
  threatRecords = [],
  threatSource = 'unmatched',
  threatProbability = null
} = {}) {
  const threats = normalizeThreatRecords(threatRecords)
  const preventiveBarriers = buildPreventiveBarriers(riskPoint)
  const initialRiskValue = getInitialRiskValue(riskPoint)
  const normalizedThreatProbability = threatProbability == null
    ? calculateThreatProbabilityFromRecords(threats)
    : Number(clamp(threatProbability, 0, 1).toFixed(4))
  const barrierFailureProbability = preventiveBarriers.length > 0
    ? Number(preventiveBarriers.reduce((product, barrier) => product * barrier.failureProbability, 1).toFixed(6))
    : 1

  const residualRiskValue = normalizedThreatProbability == null
    ? initialRiskValue
    : Number((initialRiskValue * barrierFailureProbability).toFixed(2))

  const penetrationProbability = normalizedThreatProbability == null
    ? null
    : Number((normalizedThreatProbability * barrierFailureProbability).toFixed(6))

  const residualMeta = getResidualRiskLevelMeta(residualRiskValue)

  return {
    topEvent: riskPoint.name || '未命名风险点',
    threatSource: normalizedThreatProbability == null ? 'unmatched' : getThreatSource(threats, threatSource),
    threats,
    threatProbability: normalizedThreatProbability,
    preventiveBarriers,
    barrierFailureProbability,
    penetrationProbability,
    initialRiskValue,
    residualRiskValue,
    residualRiskLevel: residualMeta.level
  }
}

export function decorateRiskPointWithBowtie(riskPoint = {}, options = {}) {
  const bowtieLeft = calculateBowtieLeftModel({
    riskPoint,
    threatRecords: options.threatRecords || riskPoint.bowtieLeft?.threats || [],
    threatSource: options.threatSource || riskPoint.bowtieLeft?.threatSource || 'unmatched',
    threatProbability: options.threatProbability ?? riskPoint.bowtieLeft?.threatProbability ?? null
  })

  const residualMeta = getResidualRiskLevelMeta(bowtieLeft.residualRiskValue)
  const fallbackLevel = residualMeta.level
  const fallbackLabel = residualMeta.label
  const fallbackControlLevel = residualMeta.controlLevel
  const fallbackColor = residualMeta.color
  return {
    ...riskPoint,
    bowtieLeft,
    initialRiskValue: bowtieLeft.initialRiskValue,
    barrierFailureProbability: bowtieLeft.barrierFailureProbability,
    penetrationProbability: bowtieLeft.penetrationProbability,
    residualRiskValue: bowtieLeft.residualRiskValue,
    residualRiskLevel: bowtieLeft.residualRiskLevel,
    residualRiskLabel: residualMeta.label,
    residualRiskControlLevel: residualMeta.controlLevel,
    residualRiskColor: residualMeta.color,
    level: riskPoint.level || fallbackLevel,
    label: riskPoint.label || fallbackLabel,
    controlLevel: riskPoint.controlLevel || fallbackControlLevel,
    color: riskPoint.color || fallbackColor,
    autoCalculatedLevel: fallbackLevel,
    autoCalculatedLabel: fallbackLabel,
    autoCalculatedControlLevel: fallbackControlLevel,
    autoCalculatedColor: fallbackColor,
    riskMethod: 'AcciMap-BN',
    lecReference: {
      L: toFiniteNumber(riskPoint.L, null),
      E: toFiniteNumber(riskPoint.E, null),
      C: toFiniteNumber(riskPoint.C, null),
      D: toFiniteNumber(riskPoint.D, null)
    }
  }
}

export function calculateCFromAccidentLegacy(accident = {}) {
  const death = toSafeNumber(accident.死亡人数)
  const injury = toSafeNumber(accident.受伤人数)
  const loss = parseEconomicLoss(accident.经济损失) ?? 0

  if (death >= 10) return 100
  if (death >= 3) return 40
  if (death >= 1) return 15

  if (injury >= 10) return 15
  if (injury >= 3) return 7
  if (injury >= 1) return 3

  if (loss >= 1000) return 15
  if (loss >= 100) return 7
  if (loss >= 10) return 3

  return 1
}

export function calculateCFromAccident(accident = {}) {
  // v1.2（A2+U2）：显式禁用 LEC 时返回 null，切断 LEC 调用链
  // 配合 algorithmConfig.js#loadMode() 的 v1_heuristic → v2_standard 迁移，防止 localStorage 残留复活 LEC
  if (ALGO_MODE.lec === null || ALGO_MODE.lec === 'disabled') return null
  if (ALGO_MODE.lec === 'v1_heuristic') return calculateCFromAccidentLegacy(accident)
  try {
    return calculateCFromAccidentV2(accident)
  } catch (e) {
    return calculateCFromAccidentLegacy(accident)
  }
}

export function calculateLFromCauses(accident = {}) {
  const direct = normalizeText(accident.直接原因)
  const indirect = normalizeText(accident.间接原因)
  const device = normalizeText(accident.工艺设备)
  const accidentType = normalizeText(accident.事故类型)
  const text = `${direct} ${indirect} ${device} ${accidentType}`

  if (/爆炸|燃烧|中毒|泄漏|超温|超压|联锁|失控/.test(text)) return 6
  if (/故障|失效|腐蚀|违章|违规|误操作|操作不当/.test(text)) return 3
  if (/检查不到位|培训不足|管理缺陷|应急不足|认知不足/.test(text)) return 1
  return 3
}

export function calculateEFromStage(accident = {}) {
  const stage = normalizeText(accident.运营阶段)
  const processOperation = normalizeText(accident.工艺操作)
  const operationCategory = normalizeText(accident.作业活动分类 || accident.operationCategory)
  const text = `${stage} ${processOperation} ${operationCategory}`

  if (/连续|生产|运行|投料|反应|储运|装置运行/.test(text)) return 6
  if (/检修|维修|清洗|切换|装卸|特殊作业|维护|变更/.test(text)) return 3
  if (/停产|临时|偶发|低频/.test(text)) return 2
  return 6
}

export function calculateStandardRisk(L, E, C) {
  const D = L * E * C
  if (D >= 320) return { ...STANDARD_RISK_LEVELS.red, D }
  if (D >= 160) return { ...STANDARD_RISK_LEVELS.orange, D }
  if (D >= 70) return { ...STANDARD_RISK_LEVELS.yellow, D }
  return { ...STANDARD_RISK_LEVELS.blue, D }
}

export function batchCalculateStandardRisk(accidents) {
  if (!accidents || accidents.length === 0) return []

  return accidents.map((accident) => {
    const rawL = toSafeNumber(accident.事故发生可能性L)
    const rawE = toSafeNumber(accident.暴露频率E)
    const rawC = toSafeNumber(accident.后果严重性C)

    const L = rawL || calculateLFromCauses(accident)
    const E = rawE || calculateEFromStage(accident)
    const C = rawC || calculateCFromAccident(accident)
    const D = L * E * C
    const standardRisk = calculateStandardRisk(L, E, C)

    return {
      ...accident,
      L,
      E,
      C,
      D,
      standardRisk,
      LEstimated: !rawL,
      EEstimated: !rawE,
      CEstimated: !rawC,
      _fromAccidentMapping: true
    }
  })
}

export function getStandardRiskDistribution(accidents) {
  const distribution = { red: 0, orange: 0, yellow: 0, blue: 0 }
  accidents.forEach((item) => {
    const level = item.standardRisk?.level
    if (level === '红') distribution.red++
    else if (level === '橙') distribution.orange++
    else if (level === '黄') distribution.yellow++
    else if (level === '蓝') distribution.blue++
  })
  return distribution
}

export function aggregateStandardRiskByDevice(accidents) {
  const deviceMap = new Map()

  accidents.forEach((item) => {
    const device = normalizeText(item.工艺设备)
    if (!device) return

    if (!deviceMap.has(device)) {
      deviceMap.set(device, {
        name: device,
        accidents: [],
        maxD: 0,
        maxResidualRiskValue: 0,
        standardRisk: null
      })
    }

    const entry = deviceMap.get(device)
    entry.accidents.push(item)
    if ((item.D || 0) > entry.maxD) {
      entry.maxD = item.D || 0
      entry.standardRisk = item.standardRisk
    }
    if ((item.residualRiskValue || 0) > entry.maxResidualRiskValue) {
      entry.maxResidualRiskValue = item.residualRiskValue || 0
    }
  })

  return [...deviceMap.values()]
    .map((entry) => ({
      name: entry.name,
      count: entry.accidents.length,
      maxD: entry.maxD,
      maxResidualRiskValue: entry.maxResidualRiskValue,
      level: entry.standardRisk?.level || '蓝',
      label: entry.standardRisk?.label || '低风险',
      controlLevel: entry.standardRisk?.controlLevel || '班组级',
      color: entry.standardRisk?.color || '#1976d2',
      accidents: entry.accidents
    }))
    .sort((a, b) => b.maxResidualRiskValue - a.maxResidualRiskValue || b.maxD - a.maxD)
}

export function calculateRiskPoint(riskPoint = {}) {
  return decorateRiskPointWithBowtie(riskPoint, riskPoint.bowtieOptions || {})
}

export function applyLecConfig(config = {}) {
  const replaceScale = (target, nextScale, fallback) => {
    const source = Array.isArray(nextScale) && nextScale.length > 0 ? nextScale : fallback
    target.splice(0, target.length, ...source.map((item) => ({ ...item })))
  }

  replaceScale(L_SCALE, config.lScale, DEFAULT_L_SCALE)
  replaceScale(E_SCALE, config.eScale, DEFAULT_E_SCALE)
  replaceScale(C_SCALE, config.cScale, DEFAULT_C_SCALE)
}

export function getDefaultLecConfig() {
  return {
    version: 1,
    lScale: DEFAULT_L_SCALE.map((item) => ({ ...item })),
    eScale: DEFAULT_E_SCALE.map((item) => ({ ...item })),
    cScale: DEFAULT_C_SCALE.map((item) => ({ ...item }))
  }
}

export const INTERVENTION_TASKS = {
  1: {
    urgent: ['立即停产并切断危险介质来源', '疏散周边人员至安全区域', '启动公司级应急预案', '通知消防与医疗支援', '持续监测有毒有害与可燃介质'],
    shortTerm: ['24 小时内提交初步事故报告', '对同类装置开展专项排查'],
    longTerm: ['组织全公司举一反三专项治理']
  },
  2: {
    urgent: ['暂停相关设备运行并降低负荷', '组织技术人员现场复核隐患'],
    shortTerm: ['7 日内形成整改方案', '15 日内完成检修或更换', '对关键岗位开展专项培训'],
    longTerm: ['修订岗位操作规程', '纳入厂级月度重点风险监控']
  },
  3: {
    urgent: ['提高日常巡检频次并完善记录'],
    shortTerm: ['纳入月度安全检查计划', '按季度组织针对性应急演练'],
    longTerm: ['持续完善安全管理体系', '纳入年度培训计划']
  }
}

export function getInterventionLevel(score, thresholds) {
  if (score >= thresholds.level1) {
    return {
      level: 1,
      label: 'I级立即干预',
      period: '立即/持续监控',
      action: '停产整改并启动应急预案，由公司级挂牌督办',
      taskList: [
        '立即停产并切断电源、气源、物料源',
        '紧急疏散人员至安全集合点',
        '启动应急预案并通知指挥部门',
        '通知外部救援力量',
        '24 小时内形成初报'
      ]
    }
  }

  if (score >= thresholds.level2) {
    return {
      level: 2,
      label: 'II级短期干预',
      period: '短期/两周内',
      action: '制定整改方案并纳入厂级重点监控',
      taskList: [
        '暂停相关设备并降低运行负荷',
        '7 日内完成隐患排查与整改方案',
        '15 日内完成维修、校验或更换',
        '开展岗位专项安全培训',
        '修订操作规程'
      ]
    }
  }

  return {
    level: 3,
    label: 'III级常规干预',
    period: '周期/长期',
    action: '纳入日常管理并持续改进',
    taskList: [
      '加强日常巡检频次',
      '纳入月度安全检查计划',
      '按季度组织应急演练',
      '持续完善安全管理体系',
      '纳入年度培训计划'
    ]
  }
}

export function getCausalImportanceThresholds(scores) {
  if (scores.length < 2) return { level1: 90, level2: 60 }
  const sorted = [...scores].sort((a, b) => a - b)
  return {
    level1: sorted[Math.floor(sorted.length * 0.75)] || 0,
    level2: sorted[Math.floor(sorted.length * 0.5)] || 0
  }
}

export { toPercent }
