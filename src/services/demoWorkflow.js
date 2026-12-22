import {
  analyzeWeightSensitivity,
  buildRiskWeightingProfile,
  scoreRiskDimensions
} from './riskWeighting'
import { assessMajorHazardFromAccident, getHazardLevelScore } from './majorHazardLevel'
import { clamp01 } from '@shared/utils/dataFormat.js'

const ACCIMAP_REQUIRED_LEVEL_IDS = [6, 5, 4, 3, 2, 1]

const LEVEL_SCORE_MAP = {
  特大: 100,
  重大: 85,
  较大: 65,
  一般: 40
}

const clamp = (value, min = 0, max = 100) => Math.min(max, Math.max(min, value))


const normalizeText = (value) => String(value ?? '').trim()

const getFirstValue = (item, keys, fallback = '') => {
  for (const key of keys) {
    const value = item?.[key]
    if (value !== undefined && value !== null && normalizeText(value) !== '') {
      return value
    }
  }
  return fallback
}

const toNumber = (value, fallback = 0) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : fallback
  const normalized = normalizeText(value).replace(/,/g, '')
  const match = normalized.match(/-?\d+(?:\.\d+)?/)
  if (!match) return fallback
  const number = Number(match[0])
  return Number.isFinite(number) ? number : fallback
}

const parseLoss = (value) => {
  const number = toNumber(value, 0)
  const text = normalizeText(value)
  if (/万/.test(text)) return number * 10000
  return number
}

const percentText = (value, digits = 1) => `${(clamp01(value) * 100).toFixed(digits)}%`

const getAccimapRecords = (accident) => {
  const records = accident?.accimapCauseRecords || accident?.acciMapCauseRecords || accident?.accimapRecords || []
  return Array.isArray(records) ? records.filter(Boolean) : []
}

const calculateSeveritySignal = (accident) => {
  const deaths = toNumber(getFirstValue(accident, ['死亡人数', '死亡', 'deaths']))
  const injuries = toNumber(getFirstValue(accident, ['受伤人数', '伤亡人数', 'injuries']))
  const loss = parseLoss(getFirstValue(accident, ['经济损失', '直接经济损失', 'economicLoss']))
  const level = normalizeText(getFirstValue(accident, ['事故等级', '等级', 'level']))

  const deathScore = clamp((deaths / 10) * 100)
  const injuryScore = clamp((injuries / 30) * 100)
  const lossScore = clamp((loss / 2000) * 100)
  const levelScore = LEVEL_SCORE_MAP[level] ?? 35

  return clamp(Math.round(deathScore * 0.42 + injuryScore * 0.2 + lossScore * 0.16 + levelScore * 0.22))
}

const calculateBnSignal = (accident) => {
  const probability = accident?.bnInference?.accidentProbability
    ?? accident?.bn?.accidentProbability
    ?? accident?.posteriorProbability
  const portraitScore = accident?.riskAssessment?.portraitScore
    ?? accident?.portraitScore
    ?? accident?.standardRisk?.score
  const probabilityScore = clamp01(probability) * 100
  const portrait = clamp(toNumber(portraitScore, 0))

  if (probabilityScore > 0 && portrait > 0) {
    return Math.round(probabilityScore * 0.62 + portrait * 0.38)
  }
  return Math.round(Math.max(probabilityScore, portrait))
}

const calculateAccimapSignal = (accident) => {
  const summary = buildAccimapConfidenceSummary(accident)
  return clamp(Math.round(summary.coverageRate * 68 + summary.averageConfidence * 32))
}

const calculateEvidenceSignal = (accident) => {
  const similarCount = Array.isArray(accident?.relatedAccidents)
    ? accident.relatedAccidents.length
    : Array.isArray(accident?.similarAccimap)
      ? accident.similarAccimap.length
      : 0
  return clamp((similarCount / 5) * 100)
}

const getYearNumber = (value) => {
  const match = normalizeText(value).match(/\d{4}/)
  if (!match) return 0
  const year = Number(match[0])
  return Number.isFinite(year) ? year : 0
}

const precomputeYearRows = (allAccidents = []) => {
  return (Array.isArray(allAccidents) ? allAccidents : [])
    .map((item) => ({
      year: getYearNumber(getFirstValue(item, ['发生时间', '事故时间', '时间', 'date', 'year'])),
      type: normalizeText(getFirstValue(item, ['事故类型', 'type']))
    }))
    .filter((item) => item.year > 0)
}

const calculateTrendSignal = (accident, yearRows, typeLookup) => {
  if (!yearRows || yearRows.length < 2) return 50

  const years = yearRows.map((item) => item.year)
  const minYear = Math.min(...years)
  const maxYear = Math.max(...years)
  const currentYear = getYearNumber(getFirstValue(accident, ['发生时间', '事故时间', '时间', 'date', 'year']))
  const recencyScore = maxYear > minYear && currentYear > 0
    ? clamp(((currentYear - minYear) / (maxYear - minYear)) * 100)
    : 50

  const accidentType = normalizeText(getFirstValue(accident, ['事故类型', 'type']))
  if (!accidentType) return Math.round(recencyScore)

  // Use a pre-grouped Map for O(1) lookups instead of filtering every row.
  const typeRows = typeLookup?.get(accidentType) ?? yearRows.filter((item) => item.type === accidentType)
  if (typeRows.length < 2) return Math.round(recencyScore)

  const recentCutoff = maxYear - Math.max(1, Math.ceil((maxYear - minYear + 1) * 0.25)) + 1
  const recentTypeCount = typeRows.filter((item) => item.year >= recentCutoff).length
  const recentShareScore = clamp((recentTypeCount / typeRows.length) * 100)
  return Math.round(recencyScore * 0.55 + recentShareScore * 0.45)
}

export function buildRiskDimensions(accident, yearRows = [], typeLookup = null) {
  return {
    probability: calculateBnSignal(accident),
    severity: calculateSeveritySignal(accident),
    evidence: calculateEvidenceSignal(accident),
    trend: calculateTrendSignal(accident, yearRows, typeLookup),
    causal: calculateAccimapSignal(accident),
    hazardLevel: getHazardLevelScore(assessMajorHazardFromAccident(accident))
  }
}

export function buildWeightingProfile(accidents = [], options = {}) {
  const safeAccidents = Array.isArray(accidents) ? accidents : []
  const yearRows = precomputeYearRows(safeAccidents)
  // 预分组：按事故类型建 Map，避'calculateTrendSignal 内每条都 O(n) filter
  const typeLookup = new Map()
  for (const row of yearRows) {
    if (!row.type) continue
    if (!typeLookup.has(row.type)) typeLookup.set(row.type, [])
    typeLookup.get(row.type).push(row)
  }
  const rows = safeAccidents.map((accident) => buildRiskDimensions(accident, yearRows, typeLookup))
  const profile = buildRiskWeightingProfile(rows, options)
  const sensitivity = options.skipSensitivity ? null : analyzeWeightSensitivity(
    safeAccidents.map((accident, index) => ({
      id: accident?.id ?? index,
      dimensions: rows[index]
    })),
    profile.combinedWeights,
    { topK: Math.min(10, Math.max(1, safeAccidents.length)), perturbations: [0.1, 0.2] }
  )
  return {
    ...profile,
    sensitivity,
    _rows: rows
  }
}

const compactWeightingProfile = (profile) => ({
  method: profile.method,
  formula: profile.formula,
  sampleCount: profile.sampleCount,
  combinedWeights: profile.combinedWeights,
  ahpWeights: profile.ahp.weights,
  entropyWeights: profile.entropy.weights,
  entropyFallback: profile.entropy.usedFallback,
  explanation: profile.explanation
})

export function rankAccidentsByRisk(accidents = [], options = {}) {
  const limit = Number.isFinite(Number(options.limit)) ? Number(options.limit) : 30
  const safeAccidents = Array.isArray(accidents) ? accidents : []
  const weightingProfile = buildWeightingProfile(safeAccidents, options)
  const compactWeighting = compactWeightingProfile(weightingProfile)

  return [...safeAccidents]
    .map((accident, index) => {
      const dimensions = weightingProfile._rows[index]
      const weighted = scoreRiskDimensions(dimensions, weightingProfile.combinedWeights)
      const legacyScore = clamp(Math.round(
        dimensions.severity * 0.42 +
        dimensions.probability * 0.27 +
        dimensions.causal * 0.21 +
        dimensions.evidence * 0.1
      ))
      const riskScore = clamp(weighted.score)

      return {
        ...accident,
        riskScore,
        riskScoreLegacy: legacyScore,
        riskScoreDetail: dimensions,
        riskScoreContributions: weighted.contributions,
        riskWeighting: compactWeighting,
        riskReason: `组合权重评分${riskScore}：历史可能性${dimensions.probability}，严重度${dimensions.severity}，证据置信度${dimensions.evidence}，趋势变化${dimensions.trend}，因果链完整度${dimensions.causal}，危险源分级${dimensions.hazardLevel}`,
        _riskOriginalIndex: index
      }
    })
    .sort((a, b) => (
      b.riskScore - a.riskScore
      || b.riskScoreDetail.severity - a.riskScoreDetail.severity
      || toNumber(b.id, 0) - toNumber(a.id, 0)
      || a._riskOriginalIndex - b._riskOriginalIndex
    ))
    .slice(0, Math.max(0, limit))
    .map(({ _riskOriginalIndex, ...item }) => item)
}

export function selectBackboneAccidents(accidents = [], options = {}) {
  return rankAccidentsByRisk(accidents, options)
}

const buildDatasetSignature = (accidents = []) => (Array.isArray(accidents) ? accidents : [])
  .map((item) => [
    item?.id,
    getFirstValue(item, ['事故名称', '事故类型', 'name']),
    getFirstValue(item, ['事故类型', 'type']),
    getFirstValue(item, ['死亡人数', 'deaths']),
    getFirstValue(item, ['受伤人数', 'injuries'])
  ].join(':'))
  .join('|')

function defaultSimilarity(accident, allAccidents, limit = 5) {
  const fields = ['事故类型', '直接原因', '间接原因', '工艺设备', '单元操作', '工艺操作', '运营阶段', '化工工艺']
  const scoreItem = (candidate) => {
    let score = 0
    fields.forEach((field) => {
      const source = normalizeText(accident?.[field])
      const target = normalizeText(candidate?.[field])
      if (source && target && source === target) score += 12
    })
    const severityGap = Math.abs(calculateSeveritySignal(accident) - calculateSeveritySignal(candidate))
    return clamp(score + Math.max(0, 25 - severityGap / 2))
  }

  return (Array.isArray(allAccidents) ? allAccidents : [])
    .filter((item) => item && item.id !== accident?.id)
    .map((item) => ({
      ...item,
      accidentId: item.id,
      similarityScore: Number(scoreItem(item).toFixed(1))
    }))
    .sort((a, b) => b.similarityScore - a.similarityScore || toNumber(a.id, 0) - toNumber(b.id, 0))
    .slice(0, limit)
}

export function createSimilarityCache(options = {}) {
  const computeSimilar = options.computeSimilar || defaultSimilarity
  let signature = ''
  const cache = new Map()

  return {
    clear() {
      signature = ''
      cache.clear()
    },
    getTopSimilar(accident, allAccidents = [], limit = 5) {
      const nextSignature = buildDatasetSignature(allAccidents)
      if (nextSignature !== signature) {
        signature = nextSignature
        cache.clear()
      }

      const accidentKey = String(accident?.id ?? '')
      const cacheKey = `${accidentKey}:${limit}`
      if (!cache.has(cacheKey)) {
        cache.set(cacheKey, computeSimilar(accident, allAccidents, limit).slice(0, limit))
      }
      return cache.get(cacheKey)
    }
  }
}

export function buildAccimapConfidenceSummary(accident, options = {}) {
  const threshold = Number.isFinite(Number(options.threshold)) ? Number(options.threshold) : 0.5
  const requiredLevelIds = options.requiredLevelIds || ACCIMAP_REQUIRED_LEVEL_IDS
  const records = getAccimapRecords(accident)
  const coveredLevelIds = new Set(records.map((record) => Number(record.levelId)).filter(Number.isFinite))
  const missingLevelIds = requiredLevelIds.filter((levelId) => !coveredLevelIds.has(levelId))
  const confidences = records
    .map((record) => Number(record.confidence))
    .filter(Number.isFinite)
    .map((value) => Math.min(1, Math.max(0, value)))
  const averageConfidence = confidences.length > 0
    ? confidences.reduce((sum, value) => sum + value, 0) / confidences.length
    : 0
  const lowConfidenceCauses = records
    .filter((record) => Number(record.confidence) < threshold)
    .map((record) => ({
      num: record.num,
      levelId: record.levelId,
      label: record.label,
      confidence: Number(record.confidence)
    }))

  const coverageRate = requiredLevelIds.length > 0
    ? (requiredLevelIds.length - missingLevelIds.length) / requiredLevelIds.length
    : 1
  const needsReview = missingLevelIds.length > 0 || lowConfidenceCauses.length > 0

  return {
    requiredLevelIds,
    coveredLevelIds: [...coveredLevelIds],
    missingLevelIds,
    coverageRate,
    averageConfidence,
    lowConfidenceCauses,
    needsReview,
    reviewHint: needsReview
      ? 'AcciMap 自动映射存在覆盖不足或低置信原因，建议人工校核'
      : 'AcciMap 六层映射完整，置信度满足系统阈值'
  }
}

function finiteMetric(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

export function buildPerformanceSummary(metrics = {}) {
  const accimapAccuracy = finiteMetric(metrics.accimap?.accuracy ?? metrics.accimapAccuracy)
  const highConfidenceRate = finiteMetric(metrics.accimap?.highConfidenceRate ?? metrics.highConfidenceRate)
  const counterfactualError = finiteMetric(
    metrics.counterfactual?.leaveOneOutAverageError ?? metrics.counterfactualError
  )

  return {
    accimapAccuracy,
    highConfidenceRate,
    counterfactualError,
    verified: accimapAccuracy != null && highConfidenceRate != null && counterfactualError != null,
    accimapAccuracyText: accimapAccuracy == null ? '未验证' : percentText(accimapAccuracy),
    highConfidenceText: highConfidenceRate == null ? '未验证' : percentText(highConfidenceRate),
    counterfactualErrorText: counterfactualError == null ? '未验证' : `±${percentText(counterfactualError)}`
  }
}

export function buildSystemSummary(options = {}) {
  const dataCount = Number.isFinite(Number(options.dataCount)) ? Number(options.dataCount) : 0
  const backboneLimit = Number.isFinite(Number(options.backboneLimit)) ? Number(options.backboneLimit) : 30
  const validation = buildPerformanceSummary(options.metrics || options.validationSummary || {})

  return {
    productName: '层链化工事故系统安全分析平台',
    shortName: 'S4J',
    fitSummary: '面向安全科学与工程实践场景，将化工事故记录转化为可解释的系统致因链、风险排序和干预建议',
    positioning: '基于层链分析四步法的安全工程工作',
    dataSummary: `内置 ${dataCount} 条化工事故示例数据，默认收敛到 Top${backboneLimit} 高风险事故骨干图。`,
    demoSteps: [
      {
        title: '① 层链构建',
        description: '导入事故数据，按已标注的 AcciMap 编码归入六层致因结构'
      },
      {
        title: '② 层链推理',
        description: '选中事故节点，计算各层后验概率，提取主导因果路径'
      },
      {
        title: '③ 层链对比',
        description: '检索历史相似事故，对比层链差异，发现系统性风险模式'
      },
      {
        title: '④ 层链干预',
        description: '模拟修复某原因，计算风险变化，输出管控建议和分级报告'
      }
    ],
    innovationPoints: [
      {
        title: '层链化系统致因建',
        description: '读取预标注的 AcciMap 编码，覆盖政府政策、监管、企业管理、技术运营、事故进展和设备环境'
      },
      {
        title: '概率推理与图学习融合',
        description: '在合格模型可用时使用 BN 后验，否则使用 AcciMap 统计关联和混合相似检索识别关键节点'
      },
      {
        title: '反事实干预闭环',
        description: '从原因识别延伸到干预前后风险变化估计，为风险分级管控和隐患治理提供操作建议'
      }
    ],
    validationItems: [
      {
        label: 'AcciMap映射准确率',
        value: validation.accimapAccuracyText,
        description: '仅在完成冻结验证后展示；未验证时显示“未验证”'
      },
      {
        label: '高置信原因占比',
        value: validation.highConfidenceText,
        description: '衡量原因映射中达到可信阈值的节点比例'
      },
      {
        label: '反事实误差',
        value: validation.counterfactualErrorText,
        description: '衡量干预情景估计与留一验证结果的平均偏差'
      }
    ],
    offlineFallbacks: [
      '预置示例数据',
      '本地规则画像',
      '缓存相似事故',
      '无 AI Key 可运行'
    ]
  }
}

export function buildIntegratedRiskAssessment(options = {}) {
  const accident = options.accident || {}
  const riskPoint = options.riskPoint || {}
  const bowtie = riskPoint.bowtieLeft || {}
  const bnInference = options.bnInference || accident.bnInference || {}

  const lecScore = toNumber(riskPoint.D ?? riskPoint.L * riskPoint.E * riskPoint.C, 0)
  const lecLevel = normalizeText(riskPoint.level || riskPoint.label || (lecScore >= 160 ? '红' : lecScore >= 70 ? '橙' : lecScore >= 20 ? '黄' : '蓝')) || '蓝'
  const preventiveBarriers = Array.isArray(bowtie.preventiveBarriers) ? bowtie.preventiveBarriers : []
  const barrierCount = preventiveBarriers.length
  const averageBarrierHealth = barrierCount > 0
    ? preventiveBarriers.reduce((sum, item) => sum + clamp01(item.healthScore), 0) / barrierCount
    : 0
  const residualRiskValue = toNumber(bowtie.residualRiskValue, 0)
  const posteriorProbability = clamp01(
    bnInference.accidentProbability
    ?? bnInference.posteriorProbability
    ?? bnInference.topSupportingNodes?.[0]?.posterior
    ?? 0
  )
  const correctedRiskScore = clamp(Math.round(
    Math.min(100, lecScore / 2) * 0.36 +
    residualRiskValue * 0.29 +
    posteriorProbability * 100 * 0.35
  ))
  const correctedRiskLevel = correctedRiskScore >= 80 ? '红' : correctedRiskScore >= 60 ? '橙' : correctedRiskScore >= 35 ? '黄' : '蓝'
  const priority = correctedRiskScore >= 80 ? '立即整改' : correctedRiskScore >= 60 ? '优先治理' : '持续跟踪'

  return {
    lec: {
      L: toNumber(riskPoint.L, 0),
      E: toNumber(riskPoint.E, 0),
      C: toNumber(riskPoint.C, 0),
      score: lecScore,
      level: lecLevel
    },
    bowtie: {
      barrierCount,
      averageBarrierHealth: Number((averageBarrierHealth * 100).toFixed(1)),
      threatProbability: clamp01(bowtie.threatProbability ?? 0),
      barrierFailureProbability: clamp01(bowtie.barrierFailureProbability ?? 0),
      residualRiskValue,
      residualRiskLevel: normalizeText(bowtie.residualRiskLevel || bowtie.residualLevel || lecLevel) || lecLevel
    },
    bn: {
      posteriorProbability: Number(posteriorProbability.toFixed(4)),
      dominantPathDepth: Number(bnInference.dominantPathDepth || bnInference.pathDepth || bnInference.topSupportingNodes?.length || 0),
      topNodeLabel: bnInference.topSupportingNodes?.[0]?.label || ''
    },
    overall: {
      correctedRiskScore,
      correctedRiskLevel,
      priority,
      summary: `LEC 初评 ${lecScore} 分，Bow-tie 残余风险 ${residualRiskValue}，BN 样本内后验（非发生概率）${(posteriorProbability * 100).toFixed(1)}%，综合判定为${priority}。`
    }
  }
}
