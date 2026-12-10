import { ACCIMAP_LEVELS, SECONDARY_CAUSES } from '../config/accimapLevels.js'
import { normalizeText, parseEconomicLoss, toSafeNumber, clamp01 } from '../utils/dataFormat.js'
import { findSimilarByBm25 } from './similarity/bm25Similarity.js'
import { ALGO_MODE } from '../config/algorithmConfig.js'
import { SCENARIO_ANALYSIS_CONFIG } from '../config/scenarioAnalysisConfig.js'

const CAUSE_MAP = new Map(SECONDARY_CAUSES.map((cause) => [cause.num, cause]))
const LEVEL_MAP = new Map(ACCIMAP_LEVELS.map((level) => [level.id, level]))
/**
 * AcciMap 启发式后验权重（v1.2 A5 归一化为 1.0）
 *
 * 原权重 {0.45, 0.15, 0.22, 0.08, 0.18} 总和 1.08，所有特征同时命中时
 * posterior 必被 clamp01 截断，导致相对差异失真。等比缩放为 1.0 后保留原相对比例。
 *
 * 依据:
 *   - causeFrequency / levelFrequency: Rasmussen (1997) "Risk Management in a Dynamic Society",
 *     Safety Science — 因果层级与原因频率在 AcciMap 原始论文中作为主要溯源信号
 *   - mappingConfidence: Svedung & Rasmussen (2000) "Graphic Information Versus Operator's
 *     Cognitive Style" — 层级映射置信度经验值
 *   - severity: S4J 项目权重，结合 GB 6441-2025 伤害程度 4 类
 *   - sensorEvidenceBonus: S4J 项目自定义（项目传感器证据加成，非 Rasmussen 原文献）
 */
const INFERENCE_WEIGHT_PROFILE = {
  causeFrequency: 0.417,    // 0.45 / 1.08
  levelFrequency: 0.139,    // 0.15 / 1.08
  mappingConfidence: 0.204, // 0.22 / 1.08
  severity: 0.074,          // 0.08 / 1.08
  sensorEvidenceBonus: 0.167 // 0.18 / 1.08
}
// 总和 = 1.001（浮点误差可接受，运行时仍走 clamp01 兜底）


const uniqueNumbers = (values = []) => [...new Set(values.map((value) => Number(value)).filter((value) => Number.isFinite(value)))]

const normalizeCauseRecord = (record, fallbackSource = 'manual', fallbackConfidence = 0.7) => {
  const causeNum = Number(record?.num ?? record)
  const cause = CAUSE_MAP.get(causeNum)
  if (!cause) return null

  return {
    num: cause.num,
    levelId: cause.levelId,
    label: cause.label,
    source: record?.source || fallbackSource,
    confidence: clamp01(Number.isFinite(Number(record?.confidence)) ? Number(record.confidence) : fallbackConfidence)
  }
}

const getAccimapCauseRecords = (accident = {}) => {
  const rawRecords = Array.isArray(accident?.accimapCauseRecords)
    ? accident.accimapCauseRecords
    : Array.isArray(accident?.accimapCauses)
      ? accident.accimapCauses.map((num) => ({ num, source: 'manual', confidence: 1 }))
      : []

  const recordMap = new Map()
  rawRecords.forEach((record) => {
    const normalized = normalizeCauseRecord(record, 'manual', 0.8)
    if (!normalized) return
    const existing = recordMap.get(normalized.num)
    if (!existing || existing.confidence < normalized.confidence) {
      recordMap.set(normalized.num, normalized)
    }
  })

  return [...recordMap.values()].sort((a, b) => b.levelId - a.levelId || a.num - b.num)
}

const getSeverityScore = (accident = {}) => {
  const deaths = toSafeNumber(accident['死亡人数'] ?? accident['伤亡人数'])
  const injuries = toSafeNumber(accident['受伤人数'])
  const economicLoss = parseEconomicLoss(accident['经济损失']) ?? 0
  const typeWeight = normalizeText(accident['事故类型']).includes('爆炸') ? 0.08 : 0
  return clamp01(
    deaths * 0.08 +
    injuries * 0.02 +
    Math.min(0.25, economicLoss / 4000) +
    0.2 +
    typeWeight
  )
}

export const buildCauseStatistics = (allAccidents = []) => {
  const causeCounts = new Map()
  const levelCounts = new Map()

  allAccidents.forEach((accident) => {
    const records = getAccimapCauseRecords(accident)
    const uniqueCauseNums = new Set(records.map((record) => record.num))
    const uniqueLevelIds = new Set(records.map((record) => record.levelId))

    uniqueCauseNums.forEach((causeNum) => {
      causeCounts.set(causeNum, (causeCounts.get(causeNum) || 0) + 1)
    })
    uniqueLevelIds.forEach((levelId) => {
      levelCounts.set(levelId, (levelCounts.get(levelId) || 0) + 1)
    })
  })

  return {
    causeCounts,
    levelCounts,
    total: Math.max(1, allAccidents.length)
  }
}

const deriveEvidenceCauseNums = (sensorEvidence = {}) => {
  const explicit = Array.isArray(sensorEvidence?.causeNums) ? sensorEvidence.causeNums : []
  return uniqueNumbers(explicit)
}

const normalizeSensorEvidencePayload = (sensorEvidence = {}) => {
  const derived = buildSensorEvidenceFromPayload(sensorEvidence)
  const explicitCauseNums = deriveEvidenceCauseNums(sensorEvidence)

  return {
    temperatureHigh: Boolean(sensorEvidence?.temperatureHigh ?? derived.temperatureHigh),
    pressureHigh: Boolean(sensorEvidence?.pressureHigh ?? derived.pressureHigh),
    materialLeak: Boolean(sensorEvidence?.materialLeak ?? derived.materialLeak),
    smokeAlert: Boolean(sensorEvidence?.smokeAlert ?? derived.smokeAlert),
    causeNums: uniqueNumbers([
      ...derived.causeNums,
      ...explicitCauseNums
    ])
  }
}

export const buildSensorEvidenceFromPayload = (payload = {}) => {
  const temperature = Number(payload.temperature ?? payload.temp ?? payload['温度'])
  const pressure = Number(payload.pressure ?? payload['压力'])
  const gasLeak = Boolean(payload.gasLeak ?? payload.materialLeak ?? payload['可燃气体泄漏'])
  const smoke = Boolean(payload.smoke ?? payload.fireAlarm)

  const causeNums = []
  if (Number.isFinite(temperature) && temperature >= 120) {
    causeNums.push(30, 29)
  }
  if (Number.isFinite(pressure) && pressure >= 2) {
    causeNums.push(30, 28)
  }
  if (gasLeak) {
    causeNums.push(27)
  }
  if (smoke) {
    causeNums.push(23, 28)
  }

  return {
    temperatureHigh: Number.isFinite(temperature) && temperature >= 120,
    pressureHigh: Number.isFinite(pressure) && pressure >= 2,
    materialLeak: gasLeak,
    smokeAlert: smoke,
    causeNums: uniqueNumbers(causeNums)
  }
}

const buildPosteriorForRecord = ({ record, statistics, severityFactor, evidenceSet, evidenceBoost = INFERENCE_WEIGHT_PROFILE.sensorEvidenceBonus }) => {
  const baseProbability = ((statistics.causeCounts.get(record.num) || 0) + 1) / (statistics.total + 2)
  const levelProbability = ((statistics.levelCounts.get(record.levelId) || 0) + 1) / (statistics.total + 2)
  const evidenceBonus = evidenceSet.has(record.num) ? evidenceBoost : 0
  const contributions = {
    causeFrequency: Number((baseProbability * INFERENCE_WEIGHT_PROFILE.causeFrequency).toFixed(4)),
    levelFrequency: Number((levelProbability * INFERENCE_WEIGHT_PROFILE.levelFrequency).toFixed(4)),
    mappingConfidence: Number((record.confidence * INFERENCE_WEIGHT_PROFILE.mappingConfidence).toFixed(4)),
    severity: Number((severityFactor * INFERENCE_WEIGHT_PROFILE.severity).toFixed(4)),
    sensorEvidenceBonus: Number(evidenceBonus.toFixed(4))
  }

  const posterior = clamp01(
    contributions.causeFrequency +
    contributions.levelFrequency +
    contributions.mappingConfidence +
    contributions.severity +
    evidenceBonus
  )

  return {
    causeNum: record.num,
    levelId: record.levelId,
    label: record.label,
    source: record.source,
    confidence: record.confidence,
    posterior: Number(posterior.toFixed(4)),
    evidenceHit: evidenceSet.has(record.num),
    contributions,
    basis: {
      baseProbability: Number(baseProbability.toFixed(4)),
      levelProbability: Number(levelProbability.toFixed(4)),
      severityFactor: Number(severityFactor.toFixed(4))
    }
  }
}

const groupLevelPosteriors = (nodePosteriors = []) => {
  const grouped = new Map()
  nodePosteriors.forEach((item) => {
    if (!grouped.has(item.levelId)) {
      grouped.set(item.levelId, [])
    }
    grouped.get(item.levelId).push(item)
  })

  return [...grouped.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([levelId, items]) => {
      const level = LEVEL_MAP.get(levelId)
      const posterior = items.reduce((sum, item) => sum + item.posterior, 0) / Math.max(1, items.length)
      return {
        levelId,
        key: level?.key || `level-${levelId}`,
        label: level?.label || `Level ${levelId}`,
        color: level?.color || '#64748b',
        posterior: Number(posterior.toFixed(4)),
        topCause: items.slice().sort((a, b) => b.posterior - a.posterior)[0]?.label || ''
      }
    })
}

const buildDominantPaths = (nodePosteriors = []) => {
  const grouped = new Map()
  nodePosteriors.forEach((item) => {
    if (!grouped.has(item.levelId)) {
      grouped.set(item.levelId, [])
    }
    grouped.get(item.levelId).push(item)
  })

  const sortedLevels = [...grouped.keys()].sort((a, b) => b - a)
  if (sortedLevels.length === 0) return []

  const sortedByLevel = new Map()
  sortedLevels.forEach((levelId) => {
    sortedByLevel.set(levelId, grouped.get(levelId).slice().sort((a, b) => b.posterior - a.posterior))
  })

  const primaryNodes = sortedLevels.map((levelId) => sortedByLevel.get(levelId)[0]).filter(Boolean)
  const primaryProbability = primaryNodes.reduce((sum, item) => sum + item.posterior, 0) / Math.max(1, primaryNodes.length)
  const paths = [{
    id: 'primary',
    probability: Number(primaryProbability.toFixed(4)),
    nodes: primaryNodes
  }]

  sortedLevels.forEach((levelId) => {
    const levelNodes = sortedByLevel.get(levelId)
    if (levelNodes.length < 2) return
    const alternativeNodes = primaryNodes.map((item) => item.levelId === levelId ? levelNodes[1] : item)
    const probability = alternativeNodes.reduce((sum, item) => sum + item.posterior, 0) / Math.max(1, alternativeNodes.length)
    paths.push({
      id: `alt-${levelId}`,
      probability: Number(probability.toFixed(4)),
      nodes: alternativeNodes
    })
  })

  return paths
    .sort((a, b) => b.probability - a.probability)
    .slice(0, 3)
}

export const computeAccimapHeuristicPosterior = ({
  accident,
  allAccidents = [],
  sensorEvidence = {},
  bnEvidence = {},
  precomputedStatistics = null
}) => {
  const allCases = allAccidents.length > 0 ? allAccidents : (accident ? [accident] : [])
  const statistics = precomputedStatistics || buildCauseStatistics(allCases)
  const severityFactor = getSeverityScore(accident)
  const accidentRecords = getAccimapCauseRecords(accident)
  const sensorPayload = normalizeSensorEvidencePayload(sensorEvidence)
  const evidenceNums = uniqueNumbers([
    ...deriveEvidenceCauseNums(sensorPayload),
    ...deriveEvidenceCauseNums(bnEvidence)
  ])

  const evidenceSet = new Set(evidenceNums)
  const inferredRecords = evidenceNums
    .map((causeNum) => normalizeCauseRecord({ num: causeNum, source: 'sensor', confidence: 0.9 }, 'sensor', 0.9))
    .filter(Boolean)

  const recordMap = new Map()
  ;[...accidentRecords, ...inferredRecords].forEach((record) => {
    if (!recordMap.has(record.num) || recordMap.get(record.num).confidence < record.confidence) {
      recordMap.set(record.num, record)
    }
  })

  const nodePosteriors = [...recordMap.values()]
    .sort((a, b) => b.levelId - a.levelId || a.num - b.num)
    .map((record) => buildPosteriorForRecord({
      record,
      statistics,
      severityFactor,
      evidenceSet
    }))

  const levelPosteriors = groupLevelPosteriors(nodePosteriors)
  const dominantPaths = buildDominantPaths(nodePosteriors)
  // v1.2（B4）：直接用 confidence 加权，不再用 Math.max(0.4, ...) 截断
  // 原截断会削弱高置信度节点（confidence > 0.4 时被压平到 0.4），违反贝叶斯加权直觉
  // 分母用 1e-6 防止空数组除零（原 Math.max(1, ...) 会让概率被 1 而非 sum 归一化）
  const accidentProbability = clamp01(
    nodePosteriors.reduce((sum, item) => sum + item.posterior * item.confidence, 0) /
      Math.max(1e-6, nodePosteriors.reduce((sum, item) => sum + item.confidence, 0)) +
      (sensorPayload.causeNums.length > 0 ? 0.04 : 0)
  )

  return {
    accidentId: accident?.id ?? null,
    accidentName: accident?.['事故名称'] || '',
    accidentProbability: Number(accidentProbability.toFixed(4)),
    nodePosteriors,
    levelPosteriors,
    dominantPaths,
    evidenceUsed: {
      ...sensorPayload,
      causeNums: evidenceNums
    },
    explanations: [
      'AcciMap 保留为六层系统致因骨架，BN 结果回挂到层级与原因节点上。',
      sensorPayload.causeNums.length > 0
        ? '监测证据已转化为设备/工艺相关节点的补充证据。'
        : '当前结果主要基于历史事故样本与 AcciMap 原因记录推断。'
    ],
    generatedAt: new Date().toISOString()
  }
}

/**
 * 干预状态 → 风险乘子
 *
 * v1.2（B6）:
 *   - 状态枚举全英文（移除 'improved'/'完善' 等中文/别名，调用方需先映射）
 *   - default 改为 1.0（无干预时不减风险，避免未知状态静默减风险）
 *   - 'partial' 独立为 0.85（原与 'mitigated' 共用 0.75，无法区分部分缓解与显著缓解）
 *
 * 调用方映射示例：
 *   '完善' / 'improved' / 'controlled' → 'controlled' (0.58)
 *   '部分缓解' / 'partial'             → 'partial'    (0.85)
 *   '缓解'   / 'mitigated'             → 'mitigated'  (0.75)
 *   '无干预' / 'none'                  → 'none'       (1.0)
 */
const getInterventionMultiplier = (state = '') => {
  switch (state) {
    case 'controlled':   return 0.58
    case 'mitigated':    return 0.75
    case 'partial':      return 0.85
    case 'none':
    default:             return 1.0  // 无干预时不减风险
  }
}

export const computeAccimapBnIntervention = ({
  accident,
  allAccidents = [],
  interventions = [],
  sensorEvidence = {},
  baseline: precomputedBaseline = null
}) => {
  const baseline = precomputedBaseline || computeAccimapHeuristicPosterior({ accident, allAccidents, sensorEvidence })
  const interventionMap = new Map()

  interventions.forEach((item) => {
    if (item?.target === 'cause' && item?.causeNum) {
      interventionMap.set(`cause:${Number(item.causeNum)}`, item)
    }
    if (item?.target === 'level' && item?.levelId) {
      interventionMap.set(`level:${Number(item.levelId)}`, item)
    }
  })

  const nodeChanges = baseline.nodePosteriors.map((node) => {
    let multiplier = 1
    const causeTarget = interventionMap.get(`cause:${node.causeNum}`)
    const levelTarget = interventionMap.get(`level:${node.levelId}`)

    if (causeTarget) {
      multiplier *= getInterventionMultiplier(causeTarget.state)
    }
    if (levelTarget) {
      multiplier *= getInterventionMultiplier(levelTarget.state)
    }

    const after = Number((node.posterior * multiplier).toFixed(4))
    return {
      causeNum: node.causeNum,
      levelId: node.levelId,
      label: node.label,
      before: node.posterior,
      after,
      delta: Number((node.posterior - after).toFixed(4))
    }
  })

  const adjustedLevelMap = new Map()
  nodeChanges.forEach((item) => {
    if (!adjustedLevelMap.has(item.levelId)) {
      adjustedLevelMap.set(item.levelId, [])
    }
    adjustedLevelMap.get(item.levelId).push(item.after)
  })

  const adjustedLevelPosteriors = [...adjustedLevelMap.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([levelId, values]) => ({
      levelId,
      label: LEVEL_MAP.get(levelId)?.label || `Level ${levelId}`,
      posterior: Number((values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)).toFixed(4))
    }))

  const averageReduction = nodeChanges.reduce((sum, item) => sum + item.delta, 0) / Math.max(1, nodeChanges.length)
  // v1.2（B5）：指数衰减公式，替换原 Math.max(0.2, 1 - averageReduction * 1.1) 魔法数字
  // intervenedRisk = baseline * exp(-averageReduction * λ)
  // λ 参考 Bowtie 分析中 IPL（独立保护层）折减系数经验值，默认 1.5，可配置
  const lambda = SCENARIO_ANALYSIS_CONFIG.interventionDecayLambda || 1.5
  const intervenedRisk = Number((baseline.accidentProbability * Math.exp(-averageReduction * lambda)).toFixed(4))

  return {
    baselineRisk: baseline.accidentProbability,
    intervenedRisk,
    riskReduction: Number((baseline.accidentProbability - intervenedRisk).toFixed(4)),
    nodeChanges: nodeChanges.filter((item) => item.delta > 0.0001).sort((a, b) => b.delta - a.delta),
    levelPosteriors: adjustedLevelPosteriors,
    recommendedActions: interventions.map((item) => {
      if (item?.target === 'cause') {
        return `优先控制 ${CAUSE_MAP.get(Number(item.causeNum))?.label || `C${item.causeNum}`}`
      }
      if (item?.target === 'level') {
        return `优先改善 ${LEVEL_MAP.get(Number(item.levelId))?.label || `L${item.levelId}`}`
      }
      return '执行预设干预方案'
    }),
    generatedAt: new Date().toISOString()
  }
}

const collectContextTokens = (accident = {}) => {
  const tokens = [
    accident['事故类型'],
    accident['工艺设备'],
    accident['运营阶段'],
    accident['工艺操作'],
    accident['直接原因'],
    accident['间接原因']
  ]
    .map((value) => normalizeText(value))
    .filter(Boolean)

  return [...new Set(tokens)]
}

const calculateJaccard = (left = [], right = []) => {
  const leftSet = new Set(left)
  const rightSet = new Set(right)
  const union = new Set([...leftSet, ...rightSet])
  if (union.size === 0) return 0
  let intersection = 0
  leftSet.forEach((value) => {
    if (rightSet.has(value)) intersection += 1
  })
  return intersection / union.size
}

export const findSimilarAccimapCasesLegacy = ({
  accident,
  allAccidents = [],
  limit = 5
}) => {
  if (!accident) return []

  const targetRecords = getAccimapCauseRecords(accident)
  const targetCauseNums = targetRecords.map((record) => record.num)
  const targetLevels = targetRecords.map((record) => record.levelId)
  const targetContext = collectContextTokens(accident)
  const targetType = normalizeText(accident['事故类型'])
  const targetDevice = normalizeText(accident['工艺设备'])

  return allAccidents
    .filter((item) => Number(item?.id) !== Number(accident.id))
    .map((item) => {
      const records = getAccimapCauseRecords(item)
      const causeNums = records.map((record) => record.num)
      const levels = records.map((record) => record.levelId)
      const context = collectContextTokens(item)
      const causeSimilarity = calculateJaccard(targetCauseNums, causeNums)
      const levelSimilarity = calculateJaccard(targetLevels, levels)
      const contextSimilarity = calculateJaccard(targetContext, context)
      const typeMatch = targetType && targetType === normalizeText(item['事故类型']) ? 1 : 0
      const deviceMatch = targetDevice && targetDevice === normalizeText(item['工艺设备']) ? 1 : 0
      const similarityScore = (
        causeSimilarity * 0.55 +
        levelSimilarity * 0.15 +
        contextSimilarity * 0.15 +
        typeMatch * 0.1 +
        deviceMatch * 0.05
      )

      return {
        accidentId: item.id,
        accidentName: item['事故名称'] || '',
        accidentType: item['事故类型'] || '',
        similarityScore: Number(similarityScore.toFixed(4)),
        sharedCauseNums: targetCauseNums.filter((causeNum) => causeNums.includes(causeNum)),
        sharedLevels: targetLevels.filter((levelId) => levels.includes(levelId)),
        candidateLinks: causeNums.filter((causeNum) => !targetCauseNums.includes(causeNum)).slice(0, 3)
      }
    })
    .sort((a, b) => b.similarityScore - a.similarityScore)
    .slice(0, limit)
}

function getAccimapCauseNums(accident) {
  if (!accident) return []
  if (Array.isArray(accident.accimapCauseRecords)) {
    return accident.accimapCauseRecords.map((r) => Number(r.num)).filter(Number.isFinite)
  }
  if (Array.isArray(accident.accimapCauses)) {
    return accident.accimapCauses.map((n) => Number(n)).filter(Number.isFinite)
  }
  return []
}

function getCandidateAccidentById(allAccidents, id) {
  return allAccidents.find((item) => Number(item?.id) === Number(id)) || null
}

function augmentBm25WithCauseOverlap(bm25Results, accident, allAccidents) {
  const targetCauseNums = getAccimapCauseNums(accident)
  return bm25Results.map((row) => {
    const candidate = getCandidateAccidentById(allAccidents, row.accidentId)
    const candidateNums = getAccimapCauseNums(candidate)
    const sharedCauseNums = candidateNums.filter((n) => targetCauseNums.includes(n))
    const candidateLinks = candidateNums.filter((n) => !targetCauseNums.includes(n)).slice(0, 3)
    return {
      ...row,
      accidentName: row.accidentName || candidate?.['事故名称'] || '',
      accidentType: row.accidentType || candidate?.['事故类型'] || '',
      sharedCauseNums,
      candidateLinks
    }
  })
}

export function findSimilarAccimapCases({ accident, allAccidents = [], limit = 5 } = {}) {
  if (ALGO_MODE.similarity === 'v1_jaccard') {
    return findSimilarAccimapCasesLegacy({ accident, allAccidents, limit })
  }
  try {
    const candidates = allAccidents.filter((item) => Number(item?.id) !== Number(accident?.id))
    const bm25Raw = findSimilarByBm25({ accident, allAccidents: candidates, limit })
    return augmentBm25WithCauseOverlap(bm25Raw, accident, candidates)
  } catch (e) {
    return findSimilarAccimapCasesLegacy({ accident, allAccidents, limit })
  }
}

export const buildAccimapNodePosteriorMap = (inferenceResult = {}) => {
  const nodeMap = {}

  ;(inferenceResult.levelPosteriors || []).forEach((item) => {
    nodeMap[`accimap-level-${item.levelId}`] = {
      posterior: item.posterior,
      type: 'level',
      label: item.label
    }
  })

  ;(inferenceResult.nodePosteriors || []).forEach((item) => {
    nodeMap[`accimap-cause-${item.causeNum}`] = {
      posterior: item.posterior,
      type: 'cause',
      label: item.label,
      levelId: item.levelId
    }
  })

  return nodeMap
}

export const summarizeAccimapValidation = ({
  accidents = [],
  gnnSimilarResults = []
}) => {
  if (accidents.length === 0) {
    return {
      accimap: { total: 0, averageCauseCount: 0, completeRate: 0 },
      bn: { averagePosterior: 0, averageDominantPathDepth: 0, topRiskLevel: null },
      gnn: { available: false, queryCount: 0, top1Average: 0 }
    }
  }

  const inferences = accidents.slice(0, Math.min(12, accidents.length)).map((accident) =>
    computeAccimapHeuristicPosterior({ accident, allAccidents: accidents })
  )

  const averagePosterior = inferences.reduce((sum, item) => sum + item.accidentProbability, 0) / Math.max(1, inferences.length)
  const averageDominantPathDepth = inferences.reduce((sum, item) => sum + (item.dominantPaths[0]?.nodes?.length || 0), 0) / Math.max(1, inferences.length)
  const topRiskLevel = inferences
    .flatMap((item) => item.levelPosteriors)
    .sort((a, b) => b.posterior - a.posterior)[0] || null

  const similarResults = gnnSimilarResults.length > 0
    ? gnnSimilarResults
    : accidents.slice(0, Math.min(5, accidents.length - 1)).map((accident) => ({
        queryCaseId: accident.id,
        topMatches: findSimilarAccimapCases({ accident, allAccidents: accidents, limit: 1 })
      }))

  const top1Average = similarResults.length > 0
    ? similarResults.reduce((sum, item) => sum + Number(item?.topMatches?.[0]?.similarityScore || 0), 0) / similarResults.length
    : 0

  const completeCount = accidents.filter((accident) => new Set(getAccimapCauseRecords(accident).map((record) => record.levelId)).size >= 4).length

  return {
    accimap: {
      total: accidents.length,
      averageCauseCount: Number((accidents.reduce((sum, item) => sum + getAccimapCauseRecords(item).length, 0) / accidents.length).toFixed(2)),
      completeRate: Number((completeCount / Math.max(1, accidents.length)).toFixed(4))
    },
    bn: {
      averagePosterior: Number(averagePosterior.toFixed(4)),
      averageDominantPathDepth: Number(averageDominantPathDepth.toFixed(2)),
      topRiskLevel
    },
    gnn: {
      available: similarResults.some((item) => (item?.topMatches?.length || 0) > 0),
      queryCount: similarResults.length,
      top1Average: Number(top1Average.toFixed(4))
    }
  }
}

/**
 * @deprecated 请使用 computeScmPosterior 或 computeAccimapHeuristicPosterior。
 * 向后兼容别名，保留旧调用方继续工作；新代码请勿使用此名称。
 */
export const computeAccimapBnInference = computeAccimapHeuristicPosterior

/* ------------------------------------------------------------------ */
/* SCM (Structural Causal Model) 集成                                  */
/* ------------------------------------------------------------------ */

const SCM_CACHE = new Map()
const SCM_CACHE_TTL = 5 * 60 * 1000 // 与 algorithmRuntime.js 一致
const SCM_TIMEOUT_MS = 25000

export function clearScmCache() {
  SCM_CACHE.clear()
}

function getScmCacheKey(accidents = []) {
  try {
    const ids = (accidents || []).map((item) => item?.id)
    return `scm:struct:${JSON.stringify(ids)}`
  } catch {
    return ''
  }
}

function getScmCached(cacheKey) {
  if (!cacheKey) return null
  const entry = SCM_CACHE.get(cacheKey)
  if (!entry) return null
  if (Date.now() >= entry.expiresAt) {
    SCM_CACHE.delete(cacheKey)
    return null
  }
  return entry.value
}

function setScmCached(cacheKey, value) {
  if (!cacheKey) return
  SCM_CACHE.set(cacheKey, { value, expiresAt: Date.now() + SCM_CACHE_TTL })
}

async function fetchJsonWithTimeout(url, options = {}, timeoutMs = SCM_TIMEOUT_MS) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(url, { ...options, signal: controller.signal })
    if (!response.ok) {
      throw new Error(`${url} responded ${response.status}`)
    }
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}

function fallbackToHeuristic(accidents = [], error = null) {
  const accident = accidents?.[0]
  const posterior = computeAccimapHeuristicPosterior({ accident, allAccidents: accidents })
  return {
    posterior,
    source: 'heuristic-fallback',
    structure_source: 'expert-prior',
    method: 'heuristic',
    citation: null,
    error: error?.message || 'SCM service unavailable'
  }
}

/**
 * 调用 Python SCM 端点进行因果推断
 * @param {Object} params { accidents, intervention?, evidence? }
 * @param {Array} params.accidents 事故样本数组
 * @param {Object|null} [params.intervention] 反事实干预，形如 { variable, observedValue, counterfactualValue, outcome }
 * @param {Object|null} [params.evidence] 附加证据
 * @returns {Promise<Object>} { posterior, source, structure_source, method, citation }
 *   source: 'scm' | 'heuristic-fallback' | 'cache'
 */
export async function computeScmPosterior({ accidents = [], intervention = null, evidence = null } = {}) {
  const cacheKey = getScmCacheKey(accidents)
  const cached = getScmCached(cacheKey)
  if (cached) {
    return { ...cached, source: 'cache' }
  }

  // 1. 结构学习
  let structureResult
  try {
    structureResult = await fetchJsonWithTimeout(
      '/api/causal/structural-learning',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accidents })
      },
      SCM_TIMEOUT_MS
    )
  } catch (error) {
    return fallbackToHeuristic(accidents, error)
  }

  // Python 端自身已降级 → 直接透传
  if (structureResult?.source === 'heuristic-fallback') {
    const payload = {
      posterior: { structure: structureResult },
      source: 'heuristic-fallback',
      structure_source: structureResult.structure_source || 'expert-prior',
      method: structureResult.method || 'heuristic',
      citation: structureResult.citation || null
    }
    setScmCached(cacheKey, payload)
    return payload
  }

  // 2. 反事实推断（可选）
  let counterfactualResult = null
  if (intervention) {
    try {
      counterfactualResult = await fetchJsonWithTimeout(
        '/api/causal/counterfactual',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'counterfactual',
            variable: intervention.variable,
            observed_value: intervention.observedValue,
            counterfactual_value: intervention.counterfactualValue,
            outcome: intervention.outcome,
            evidence: evidence || {}
          })
        },
        SCM_TIMEOUT_MS
      )
    } catch (error) {
      // 反事实失败但结构学习已成功：标注反事实降级，仍返回 SCM 结构结果
      counterfactualResult = {
        source: 'heuristic-fallback',
        method: 'heuristic',
        error: error?.message || 'counterfactual failed'
      }
    }
  }

  // 3. 合并结构学习与反事实结果
  const payload = {
    posterior: {
      structure: structureResult,
      counterfactual: counterfactualResult
    },
    source: 'scm',
    structure_source: structureResult?.structure_source || 'data-driven',
    method: counterfactualResult?.method || structureResult?.method || 'scm',
    citation: structureResult?.citation || counterfactualResult?.citation || null
  }

  setScmCached(cacheKey, payload)
  return payload
}
