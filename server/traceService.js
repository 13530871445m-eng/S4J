/**
 * server/traceService.js - backend Trace core service
 * 将事故溯源计算从前端主线程卸载到 Node.js 后端
 */
import { ACCIMAP_LEVELS, SECONDARY_CAUSES } from '../shared/config/accimapLevels.js'
import {
  computeAccimapBnInference,
  computeAccimapBnIntervention,
  findSimilarAccimapCases,
  summarizeAccimapValidation
} from '../shared/services/accimapInference.js'
import { normalizeText, parseEconomicLoss, toSafeNumber, avgField } from '../shared/utils/dataFormat.js'
import { buildCbrPortrait } from '../shared/services/similarity/cbrRetrieval.js'
import { ALGO_MODE_DEFAULT } from '../shared/config/algorithmConfig.js'
import { ensureAccidentEmbeddings } from './services/workbench/embeddingCache.js'

// ALGO_MODE: backend uses the shared default value (no localStorage here)
const ALGO_MODE = { ...ALGO_MODE_DEFAULT }

// ── LRU 缓存 ──────────────────────────────────────────────────────────
// 缓存键必须包含 fields：buildFullTrace 在有 fields 限制时会返回“部分结果”
// （例如启动预热只用 ['chain']），若仅按 accidentId 命中缓存，会把部分结果
// 误当作完整 trace 返回（缺失 BN 推理 / 相似事故 / 反事实等）。见下方 bug 修复。
const traceCache = new Map()
const TRACE_CACHE_MAX = 50

function traceCacheKeyFor(accidentId, fields = []) {
  const normalized = [...new Set(
    (Array.isArray(fields) ? fields : []).map((f) => String(f).trim()).filter(Boolean)
  )].sort()
  return `${accidentId}|${normalized.join(',') || 'all'}`
}

function cacheGet(key) { return traceCache.get(key) ?? null }
function cacheSet(key, value) {
  traceCache.set(key, value)
  if (traceCache.size > TRACE_CACHE_MAX) {
    const firstKey = traceCache.keys().next().value
    traceCache.delete(firstKey)
  }
}
export function clearTraceCache() { traceCache.clear() }

// ── 并发控制 ──────────────────────────────────────────────────────────
const MAX_CONCURRENT = 4
let activeCount = 0
const pendingQueue = []

function acquireSlot() {
  return new Promise((resolve) => {
    if (activeCount < MAX_CONCURRENT) {
      activeCount++
      resolve()
    } else {
      pendingQueue.push(resolve)
    }
  })
}

function releaseSlot() {
  activeCount--
  if (pendingQueue.length > 0) {
    activeCount++
    pendingQueue.shift()()
  }
}

// 请求去重：同一 accidentId 的并发请求合并
const inflightRequests = new Map()

// ── 辅助函数（从 visData.js 提取）────────────────────────────────────

const LEVEL_SCORE_MAP = { 特大: 100, 重大: 85, 较大: 65, 一般: 40 }

function calculateSeverityScoreLegacy(item) {
  const death = toSafeNumber(item.死亡人数)
  const injury = toSafeNumber(item.受伤人数)
  const loss = parseEconomicLoss(item.经济损失) ?? 0
  const levelScore = LEVEL_SCORE_MAP[normalizeText(item.事故等级)] ?? 35

  let deathScore = 0
  if (death >= 10) deathScore = 100
  else if (death >= 5) deathScore = 85
  else if (death >= 3) deathScore = 70
  else if (death >= 2) deathScore = 55
  else if (death >= 1) deathScore = 40

  let injuryScore = 0
  if (injury >= 20) injuryScore = 100
  else if (injury >= 10) injuryScore = 75
  else if (injury >= 5) injuryScore = 55
  else if (injury >= 3) injuryScore = 40
  else if (injury >= 1) injuryScore = 25

  let lossScore = 0
  if (loss >= 1000) lossScore = 100
  else if (loss >= 500) lossScore = 80
  else if (loss >= 100) lossScore = 60
  else if (loss >= 50) lossScore = 45
  else if (loss >= 10) lossScore = 30
  else if (loss >= 1) lossScore = 15

  return Math.round(deathScore * 0.45 + injuryScore * 0.2 + lossScore * 0.15 + levelScore * 0.2)
}

export function calculateSeverityScore(item) {
  return calculateSeverityScoreLegacy(item)
}

function getRiskLevelLegacy(score) {
  if (score >= 70) return '高'
  if (score >= 40) return '中'
  return '低'
}

function getRiskLevel(scoreOrProb) {
  return getRiskLevelLegacy(scoreOrProb)
}

function formatEconomicLoss(value) {
  const loss = typeof value === 'number' ? value : parseEconomicLoss(value)
  if (loss == null || !Number.isFinite(loss)) return '暂无数据'
  if (loss === 0) return '0 万'
  return `${loss.toFixed(loss >= 100 ? 0 : 2).replace(/\.00$/, '')} 万`
}

const uniqueValues = (values) => Array.from(new Set(values.filter(Boolean)))

const collectValues = (items, field, limit = 3) => {
  const counter = new Map()
  items.forEach((item) => {
    const value = normalizeText(item[field])
    if (!value) return
    counter.set(value, (counter.get(value) || 0) + 1)
  })
  return [...counter.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([value, count]) => ({ value, count }))
}

const getConfidenceScore = (sampleCount) => Math.min(100, Math.round((sampleCount / 8) * 100))

function calculatePredictionRiskLegacy({ probabilityRatio, severityScore, sampleCount }) {
  const confidence = getConfidenceScore(sampleCount)
  const riskScore = Math.round((probabilityRatio * 100) * 0.45 + severityScore * 0.4 + confidence * 0.15)
  let riskLevel = getRiskLevelLegacy(riskScore)
  if (sampleCount < 3 && riskLevel === '高') riskLevel = '中'
  return { riskScore, riskLevel, confidence, sampleWarning: sampleCount < 3 ? '样本不足，仅供参考' : null }
}

function calculatePredictionRisk({ probabilityRatio, severityScore, sampleCount }) {
  return calculatePredictionRiskLegacy({ probabilityRatio, severityScore, sampleCount })
}

function getCausalImportanceThresholds(scores) {
  if (scores.length < 2) return { level1: 90, level2: 60 }
  const sorted = [...scores].sort((a, b) => a - b)
  return {
    level1: sorted[Math.floor(sorted.length * 0.75)] || 0,
    level2: sorted[Math.floor(sorted.length * 0.5)] || 0
  }
}

function getInterventionLevel(score, thresholds) {
  if (score >= thresholds.level1) {
    return {
      level: 1, label: 'I级立即干预', period: '立即/持续监控',
      action: '停产整改并启动应急预案，由公司级挂牌督办',
      taskList: ['立即停产并切断电源、气源、物料源', '紧急疏散人员至安全集合点', '启动应急预案并通知指挥部门', '通知外部救援力量', '24 小时内形成初步报告']
    }
  }
  if (score >= thresholds.level2) {
    return {
      level: 2, label: 'II级短期干预', period: '短期/两周内',
      action: '制定整改方案并纳入厂级重点监控',
      taskList: ['暂停相关设备并降低运行负荷', '7 日内完成隐患排查与整改方案', '15 日内完成维修、校验或更换', '开展岗位专项安全培训', '修订操作规程']
    }
  }
  return {
    level: 3, label: 'III级常规干预', period: '周期/长期',
    action: '纳入日常管理并持续改进',
    taskList: ['加强日常巡检频次', '纳入月度安全检查计划', '按季度组织应急演练', '持续完善安全管理体系', '纳入年度培训计划']
  }
}

function percentText(value) {
  if (value == null || Number.isNaN(Number(value))) return '--'
  return `${(Number(value) * 100).toFixed(1)}%`
}

function finiteMetric(value) {
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function buildPerformanceSummary(metrics = {}) {
  const accimapAccuracy = finiteMetric(metrics.accimap?.accuracy ?? metrics.accimapAccuracy)
  const highConfidenceRate = finiteMetric(metrics.accimap?.highConfidenceRate ?? metrics.highConfidenceRate)
  const counterfactualError = finiteMetric(metrics.counterfactual?.leaveOneOutAverageError ?? metrics.counterfactualError)
  return {
    accimapAccuracy, highConfidenceRate, counterfactualError,
    verified: accimapAccuracy != null && highConfidenceRate != null && counterfactualError != null,
    accimapAccuracyText: accimapAccuracy == null ? '未验证' : percentText(accimapAccuracy),
    highConfidenceText: highConfidenceRate == null ? '未验证' : percentText(highConfidenceRate),
    counterfactualErrorText: counterfactualError == null ? '未验证' : `±${percentText(counterfactualError)}`
  }
}

// ── AcciMap 置信度（从 demoWorkflow.js 提取核心逻辑）─────────────────
const ACCIMAP_REQUIRED_LEVEL_IDS = [1, 2, 3, 4, 5, 6]

function getAccimapRecords(accident) {
  if (!accident) return []
  const causes = accident.accimapCauses
  if (!Array.isArray(causes)) return []
  return causes.map((num) => {
    const cause = SECONDARY_CAUSES.find((c) => c.num === num)
    if (!cause) return null
    const levelInfo = ACCIMAP_LEVELS.find((l) => l.id === cause.levelId)
    return {
      num: cause.num,
      levelId: cause.levelId,
      label: cause.label,
      levelLabel: levelInfo?.label || `Level ${cause.levelId}`,
      confidence: accident.accimapConfidence?.[num] ?? 0.7
    }
  }).filter(Boolean)
}

function buildAccimapConfidenceSummary(accident, options = {}) {
  const threshold = Number.isFinite(Number(options.threshold)) ? Number(options.threshold) : 0.5
  const requiredLevelIds = options.requiredLevelIds || ACCIMAP_REQUIRED_LEVEL_IDS
  const records = getAccimapRecords(accident)
  const coveredLevelIds = new Set(records.map((r) => Number(r.levelId)).filter(Number.isFinite))
  const missingLevelIds = requiredLevelIds.filter((id) => !coveredLevelIds.has(id))
  const confidences = records.map((r) => Number(r.confidence)).filter(Number.isFinite).map((v) => Math.min(1, Math.max(0, v)))
  const averageConfidence = confidences.length > 0 ? confidences.reduce((s, v) => s + v, 0) / confidences.length : 0
  const lowConfidenceCauses = records
    .filter((r) => Number(r.confidence) < threshold)
    .map((r) => ({ num: r.num, levelId: r.levelId, label: r.label, confidence: Number(r.confidence) }))
  const coverageRate = requiredLevelIds.length > 0 ? (requiredLevelIds.length - missingLevelIds.length) / requiredLevelIds.length : 1
  const needsReview = missingLevelIds.length > 0 || lowConfidenceCauses.length > 0
  return {
    requiredLevelIds, coveredLevelIds: [...coveredLevelIds], missingLevelIds,
    coverageRate, averageConfidence, lowConfidenceCauses, needsReview,
    reviewHint: needsReview
      ? 'AcciMap 自动映射存在覆盖不足或低置信原因，建议人工校核。'
      : 'AcciMap 六层映射完整，置信度满足系统阈值。'
  }
}

// ── AcciMap 重要性（从 visData.js buildAcciMapImportance 提取）───────
function buildAcciMapImportance(accident, activeData) {
  if (!accident.accimapCauses || !Array.isArray(accident.accimapCauses)) return []
  const levelCauses = {}
  accident.accimapCauses.forEach((num) => {
    const cause = SECONDARY_CAUSES.find((c) => c.num === num)
    if (cause) {
      if (!levelCauses[cause.levelId]) {
        const levelInfo = ACCIMAP_LEVELS.find((l) => l.id === cause.levelId)
        levelCauses[cause.levelId] = {
          levelId: cause.levelId,
          label: levelInfo?.label || `Level ${cause.levelId}`,
          color: levelInfo?.color || '#999',
          causes: []
        }
      }
      const freq = activeData.filter((d) => Array.isArray(d.accimapCauses) && d.accimapCauses.includes(num)).length
      levelCauses[cause.levelId].causes.push({ label: cause.label, num: cause.num, score: freq })
    }
  })
  return Object.values(levelCauses).map((level) => {
    level.topCauses = level.causes.sort((a, b) => b.score - a.score).slice(0, 3)
    level.isBridge = level.causes.some((c) =>
      activeData.some((d) => Array.isArray(d.accimapCauses) && d.accimapCauses.includes(c.num) && d.id !== accident.id)
    )
    return level
  })
}

// ── 反事实推演（从 visData.js 提取核心逻辑）─────────────────────────

function getCounterfactualSimilarityScoreLegacy(accident, item, ignoredField = '') {
  let score = 0
  if (ignoredField !== '事故类型' && normalizeText(item.事故类型) && item.事故类型 === accident.事故类型) score += 3
  if (ignoredField !== '直接原因' && normalizeText(item.直接原因) && item.直接原因 === accident.直接原因) score += 4
  if (ignoredField !== '间接原因' && normalizeText(item.间接原因) && item.间接原因 === accident.间接原因) score += 3
  if (ignoredField !== '工艺设备' && normalizeText(item.工艺设备) && item.工艺设备 === accident.工艺设备) score += 2
  if (ignoredField !== '运营阶段' && normalizeText(item.运营阶段) && item.运营阶段 === accident.运营阶段) score += 2
  if (ignoredField !== '工艺操作' && normalizeText(item.工艺操作) && item.工艺操作 === accident.工艺操作) score += 1
  if (ignoredField !== '化工工艺' && normalizeText(item.化工工艺) && item.化工工艺 === accident.化工工艺) score += 1
  if (ignoredField !== '行业' && normalizeText(item.行业) && item.行业 === accident.行业) score += 1
  return score
}

const CF_SEMANTIC_FIELDS = ['事故类型', '直接原因', '间接原因', '工艺设备', '运营阶段', '工艺操作', '化工工艺', '行业']

function counterfactualCorpusText(accident) {
  return buildSemanticText(accident, '')
}

function buildSemanticText(accident = {}, ignoredField = '') {
  return CF_SEMANTIC_FIELDS
    .filter((field) => field !== ignoredField)
    .map((field) => String(accident?.[field] || ''))
    .filter(Boolean)
    .join(' ')
}

async function getCounterfactualSimilarityScore(accident, item, runPythonFn, ignoredField = '', corpus = null) {
  if (ALGO_MODE.similaritySemantic === 'v1_field_weight') {
    return getCounterfactualSimilarityScoreLegacy(accident, item, ignoredField)
  }
  // 语料 embeddings 已预编码（见 buildCounterfactualScenarios）：直接在 Node 内算余弦，
  // 避免对每个 (accident,item) 对都发一次 Python 往返 —— 这是预热 O(N^2) 编码瓶颈的根因修复。
  // embeddings 在缓存层已 L2 归一化，点积即余弦，与原 Python util.cos_sim 数学等价。
  if (corpus && corpus instanceof Map) {
    const q = corpus.get(String(accident?.id ?? ''))
    const v = corpus.get(String(item?.id ?? ''))
    if (q && v && q.length && v.length) {
      let s = 0
      const len = Math.min(q.length, v.length)
      for (let i = 0; i < len; i++) s += q[i] * v[i]
      return Math.round(s * 17)
    }
    // 意外缺失则降级到字段加权 legacy，避免误判为 0
    return getCounterfactualSimilarityScoreLegacy(accident, item, ignoredField)
  }
  try {
    const rowsA = [buildSemanticText(accident, ignoredField)]
    const rowsB = [buildSemanticText(item, ignoredField)]
    const result = await runPythonFn('similarity_service.py', { rowsA, rowsB })
    const matrix = result?.matrix
    const value = Number(matrix?.[0]?.[0] ?? 0)
    if (!Number.isFinite(value)) return getCounterfactualSimilarityScoreLegacy(accident, item, ignoredField)
    return Math.round(value * 17)
  } catch (e) {
    return getCounterfactualSimilarityScoreLegacy(accident, item, ignoredField)
  }
}

function buildCounterfactualProfile(items, totalCount) {
  if (!items.length) {
    return { sampleCount: 0, avgSeverity: 0, avgDeaths: 0, avgInjuries: 0, riskScore: 0, riskLevel: '低', confidence: 0, topDirectCauses: [], topIndirectCauses: [] }
  }
  const avgSeverity = Math.round(items.reduce((sum, item) => sum + calculateSeverityScore(item), 0) / items.length)
  const prediction = calculatePredictionRisk({
    probabilityRatio: items.length / Math.max(1, totalCount),
    severityScore: avgSeverity,
    sampleCount: items.length
  })
  return {
    sampleCount: items.length,
    avgSeverity,
    avgDeaths: Number(avgField(items, '死亡人数').toFixed(1)),
    avgInjuries: Number(avgField(items, '受伤人数').toFixed(1)),
    riskScore: prediction.riskScore,
    riskLevel: prediction.riskLevel,
    confidence: prediction.confidence,
    topDirectCauses: collectValues(items, '直接原因'),
    topIndirectCauses: collectValues(items, '间接原因')
  }
}

function riskScoreToProbability(score) {
  const value = Number(score)
  if (!Number.isFinite(value)) return 0.5
  return Math.max(0.01, Math.min(0.99, value / 100))
}

function buildCounterfactualScmModel(baselineProbability, intervenedProbability) {
  const p = riskScoreToProbability(baselineProbability * 100)
  const q = Math.min(p, riskScoreToProbability(intervenedProbability * 100))
  return {
    edges: [['intervention', 'accident']],
    cpds: {
      intervention: { states: [0, 1], values: [[0.5], [0.5]], state_names: { intervention: [0, 1] } },
      accident: {
        states: [0, 1],
        values: [[Number((1 - p).toFixed(6)), Number((1 - q).toFixed(6))], [Number(p.toFixed(6)), Number(q.toFixed(6))]],
        evidence: ['intervention'], evidence_card: [2],
        state_names: { accident: [0, 1], intervention: [0, 1] }
      }
    }
  }
}

async function calculateScmScenario({ accident, allAccidents, candidate, baselineRiskScore, localAdjustedRiskScore }, runPythonFn) {
  if (ALGO_MODE.counterfactual === 'v1_weighted') return null
  const baselineRisk = riskScoreToProbability(baselineRiskScore)
  const intervenedRisk = riskScoreToProbability(localAdjustedRiskScore)
  try {
    const response = await runPythonFn('causal_service.py', {
      accident, allAccidents, baselineRisk,
      model: buildCounterfactualScmModel(baselineRisk, intervenedRisk),
      intervention: { variable: 'intervention', value: 1 },
      evidence: {},
      query_var: 'accident',
      baseline_risk: baselineRisk
    })
    if (!response || response.status !== 'ok') return null
    const intervenedProbability = Number(response.intervened_risk ?? response.intervenedRisk)
    if (!Number.isFinite(intervenedProbability)) return null
    const adjustedRiskScore = Math.max(0, Math.min(baselineRiskScore, Math.round(intervenedProbability * 100)))
    const reduction = Math.max(0, baselineRiskScore - adjustedRiskScore)
    if (reduction <= 0) return null
    return {
      adjustedRiskScore, reduction,
      reductionRate: baselineRiskScore > 0 ? Math.round((reduction / baselineRiskScore) * 100) : 0,
      source: 'scm',
      explanationSuffix: `截断因子化 do 干预估计 ${candidate.action} 后，样本内后验从 ${(baselineRisk * 100).toFixed(1)}% 变为 ${(intervenedProbability * 100).toFixed(1)}%。这不是事故发生概率。`
    }
  } catch (e) {
    return null
  }
}

async function buildCounterfactualScenarios(accident, baselineRiskScore, activeData, runPythonFn) {
  // 反事实相似度：把"全量事故的语义文本 embeddings"只编码一次（按 dataset_signature 落盘缓存，
  // 跨预热的所有 516 个事故复用），之后每个 (accident,item) 对只在 Node 内算余弦。
  // 原实现为每个对发一次 Python 2-文本编码（≈516×515 次），是启动预热半小时 CPU 飙升的根因。
  let cfCorpus = null
  if (ALGO_MODE.similaritySemantic !== 'v1_field_weight' && typeof runPythonFn === 'function') {
    try {
      cfCorpus = await ensureAccidentEmbeddings(activeData, runPythonFn, {
        textOf: counterfactualCorpusText,
        variant: 'counterfactual'
      })
    } catch (e) {
      cfCorpus = null // 编码失败则回退到逐对 Python（保持原行为）
    }
  }
  const contextPool = (await Promise.all(
    activeData
      .filter((item) => item.id !== accident.id)
      .map(async (item) => ({ item, score: await getCounterfactualSimilarityScore(accident, item, runPythonFn, '', cfCorpus) }))
  ))
    .filter(({ score }) => score >= 3)
    .sort((a, b) => b.score - a.score || calculateSeverityScore(b.item) - calculateSeverityScore(a.item))
    .slice(0, 18)
    .map(({ item }) => item)

  const fallbackPool = contextPool.length >= 4
    ? contextPool
    : activeData.filter((item) => item.id !== accident.id && normalizeText(item.事故类型) && item.事故类型 === accident.事故类型)

  const baselinePool = [accident, ...fallbackPool].slice(0, 18)
  const baselineProfile = buildCounterfactualProfile(baselinePool, activeData.length)

  const INTERVENTION_COST_MAP = {
    '直接原因': { cost: 2, priority: '高' },
    '间接原因': { cost: 4, priority: '中' },
    '工艺设备': { cost: 5, priority: '中' },
    '运营阶段': { cost: 2, priority: '高' },
    '工艺操作': { cost: 1, priority: '高' },
    '化工工艺': { cost: 5, priority: '中' }
  }

  const scenarioCandidates = [
    { field: '直接原因', action: '控制直接原因', reason: '针对直接原因开展专项治理' },
    { field: '间接原因', action: '消除深层诱因', reason: '削弱长期管理和制度诱因' },
    { field: '工艺设备', action: '替换关键设备', reason: '优化设备选型与维护策略' },
    { field: '运营阶段', action: '优化运行阶段', reason: '调整高风险作业阶段的防控措施' },
    { field: '工艺操作', action: '规范工艺操作', reason: '收紧关键操作步骤的执行条件' },
    { field: '化工工艺', action: '优化化工工艺', reason: '从工艺设计侧降低事故触发条件' }
  ]

  const scenarios = (await Promise.all(
    scenarioCandidates.map(async (candidate) => {
      const targetValue = normalizeText(accident[candidate.field])
      if (!targetValue) return null

      const interventionPool = baselinePool.filter((item) => normalizeText(item[candidate.field]) !== targetValue)
      if (interventionPool.length < 3) return null

      const interventionProfile = buildCounterfactualProfile(interventionPool, activeData.length)
      const adjustedRiskScore = Math.min(
        baselineRiskScore,
        Math.round(baselineRiskScore * 0.45 + interventionProfile.riskScore * 0.55)
      )
      let reduction = Math.max(0, baselineRiskScore - adjustedRiskScore)

      const scmScenario = await calculateScmScenario(
        { accident, allAccidents: activeData, candidate, baselineRiskScore, localAdjustedRiskScore: adjustedRiskScore },
        runPythonFn
      ).catch(() => null)

      const finalAdjustedRiskScore = scmScenario?.adjustedRiskScore ?? adjustedRiskScore
      reduction = scmScenario?.reduction ?? reduction
      const reductionRate = baselineRiskScore > 0 ? Math.round((reduction / baselineRiskScore) * 100) : 0

      if (reduction <= 0) return null

      const costInfo = INTERVENTION_COST_MAP[candidate.field] || { cost: 3, priority: '中' }

      return {
        field: candidate.field,
        targetValue,
        action: candidate.action,
        reason: candidate.reason,
        baselineRiskScore,
        baselineSampleCount: baselineProfile.sampleCount,
        adjustedRiskScore: finalAdjustedRiskScore,
        adjustedRiskLevel: getRiskLevel(finalAdjustedRiskScore),
        reduction,
        reductionRate,
        cost: costInfo.cost,
        priority: costInfo.priority,
        supportSampleCount: interventionProfile.sampleCount,
        confidence: interventionProfile.confidence,
        avgSeverity: interventionProfile.avgSeverity,
        avgDeaths: interventionProfile.avgDeaths,
        avgInjuries: interventionProfile.avgInjuries,
        residualTopDirectCauses: interventionProfile.topDirectCauses,
        residualTopIndirectCauses: interventionProfile.topIndirectCauses,
        adjustedRiskScoreV2: scmScenario?.adjustedRiskScore ?? adjustedRiskScore,
        reductionV2: scmScenario?.reduction ?? reduction,
        source: scmScenario?.source || 'weighted-local',
        explanation: scmScenario?.explanationSuffix || `${candidate.action}后，参考 ${interventionProfile.sampleCount} 起相似事故样本，综合风险预计下降 ${reduction} 分。`
      }
    })
  ))
    .filter(Boolean)
    .sort((a, b) => b.reduction - a.reduction || b.confidence - a.confidence)
    .slice(0, 4)

  const best = scenarios.length > 0 ? scenarios.reduce((a, b) => {
    const scoreA = a.reductionRate * 0.6 + (6 - a.cost) * 0.4
    const scoreB = b.reductionRate * 0.6 + (6 - b.cost) * 0.4
    return scoreA > scoreB ? a : b
  }) : null

  const secondary = scenarios.length > 1 ? scenarios.filter((s) => s !== best)[0] : null

  return {
    scenarios,
    bestIntervention: best && secondary ? {
      action: best.action,
      secondaryAction: secondary.action,
      totalReduction: best.reductionRate + secondary.reductionRate,
      totalCost: Math.round((best.cost + secondary.cost) / 2)
    } : null
  }
}

// ── 主入口：buildFullTrace ────────────────────────────────────────────

/**
 * 构建完整的事故溯源数据
 * @param {number} accidentId - 事故 ID
 * @param {object} options - 可选参数
 * @param {string[]} options.fields - 按需计算的字段列表，不传则计算全部
 * @param {Function} options.runPythonService - Python 服务调用函数
 * @param {Function} options.getAllAccidents - 获取全部事故数据的函数
 * @returns {Promise<object|null>} - trace 结果对象
 */
export async function buildFullTrace(accidentId, options = {}) {
  const { fields, runPythonService: runPythonFn, getAllAccidents } = options

  // 缓存键包含 fields，避免部分结果（如预热的 ['chain']）被误当作完整 trace 返回
  const cacheKey = traceCacheKeyFor(accidentId, fields)

  // 检查缓存
  const cached = cacheGet(cacheKey)
  if (cached) return cached

  // 请求去重（同样按 fields 区分，避免不同字段组合的请求共享同一计算结果）
  if (inflightRequests.has(cacheKey)) {
    return inflightRequests.get(cacheKey)
  }

  const promise = _buildFullTraceInner(accidentId, { fields, runPythonFn, getAllAccidents })
  inflightRequests.set(cacheKey, promise)

  try {
    const result = await promise
    if (result) cacheSet(cacheKey, result)
    return result
  } finally {
    inflightRequests.delete(cacheKey)
  }
}

async function _buildFullTraceInner(accidentId, { fields, runPythonFn, getAllAccidents }) {
  await acquireSlot()
  try {
    const allAccidents = getAllAccidents()
    const accident = allAccidents.find((a) => Number(a.id) === accidentId)
    if (!accident) return null

    const activeData = allAccidents
    const shouldCompute = (field) => !fields || fields.length === 0 || fields.includes(field) || fields.includes('all')

    // ── 严重度 & 画像 ──────────────────────────────────────────────
    const severityScore = calculateSeverityScore(accident)
    const sameTypeCount = activeData.filter((item) => item.事故类型 && item.事故类型 === accident.事故类型).length
    const sameDirectCount = activeData.filter((item) => item.直接原因 && item.直接原因 === accident.直接原因).length
    const recurrenceScore = Math.min(100, Math.round(((sameTypeCount + sameDirectCount) / Math.max(1, activeData.length)) * 120))
    const portraitScoreV1 = Math.round(severityScore * 0.75 + recurrenceScore * 0.25)
    let portraitScore = portraitScoreV1
    if (ALGO_MODE.cbrPortrait !== 'v1_field_weight') {
      try {
        portraitScore = buildCbrPortrait({ accident, allAccidents: activeData }).portraitScore
      } catch (e) {
        portraitScore = portraitScoreV1
      }
    }

    const allSeverityScores = activeData.map((item) => calculateSeverityScore(item))
    const thresholds = getCausalImportanceThresholds(allSeverityScores)
    const intervention = getInterventionLevel(portraitScore, thresholds)

    // ── BN 推理 & 干预 ─────────────────────────────────────────────
    let bnInference = null
    let bnIntervention = null
    let sensorEvidenceState = null

    if (shouldCompute('bnInference') || shouldCompute('bnIntervention')) {
      bnInference = computeAccimapBnInference({ accident, allAccidents: activeData, sensorEvidence: {}, bnEvidence: {} })
      bnIntervention = computeAccimapBnIntervention({ accident, allAccidents: activeData, interventions: [], sensorEvidence: {} })
    }

    // ── 相似事故 ───────────────────────────────────────────────────
    let similarAccimap = []
    if (shouldCompute('similarAccimap')) {
      similarAccimap = findSimilarAccimapCases({ accident, allAccidents: activeData, limit: 5 })
    }

    // ── 验证摘要 ───────────────────────────────────────────────────
    let validationSummary = null
    if (shouldCompute('validationSummary')) {
      validationSummary = summarizeAccimapValidation({ accidents: activeData })
    }

    // ── AcciMap 层级 ───────────────────────────────────────────────
    const accimapLevelNames = []
    if (accident.accimapCauses && Array.isArray(accident.accimapCauses)) {
      const seenLevels = new Set()
      accident.accimapCauses.forEach((num) => {
        const cause = SECONDARY_CAUSES.find((c) => c.num === num)
        if (cause && !seenLevels.has(cause.levelId)) {
          seenLevels.add(cause.levelId)
          const levelInfo = ACCIMAP_LEVELS.find((l) => l.id === cause.levelId)
          if (levelInfo) {
            const levelCauses = accident.accimapCauses
              .filter((n) => SECONDARY_CAUSES.find((c) => c.num === n)?.levelId === cause.levelId)
              .map((n) => SECONDARY_CAUSES.find((c) => c.num === n)?.label)
              .filter(Boolean)
            accimapLevelNames.push({ label: levelInfo.label, color: levelInfo.color, causes: [...new Set(levelCauses)] })
          }
        }
      })
    }

    // ── AcciMap 置信度 ─────────────────────────────────────────────
    const accimapConfidence = shouldCompute('accimapConfidence')
      ? buildAccimapConfidenceSummary(accident)
      : null

    // ── AcciMap 重要性 ─────────────────────────────────────────────
    const accimapImportance = shouldCompute('accimapImportance')
      ? buildAcciMapImportance(accident, activeData)
      : []

    // ── 性能摘要 ───────────────────────────────────────────────────
    const performanceSummary = buildPerformanceSummary(validationSummary || {})

    // ── 相似事故（前端展示用）──────────────────────────────────────
    const relatedAccidents = shouldCompute('relatedAccidents')
      ? findSimilarAccimapCases({ accident, allAccidents: activeData, limit: 5 })
      : []

    // ── 反事实推演 ──────────────────────────────────────────────────
    let cfResult = { scenarios: [], bestIntervention: null }
    if (shouldCompute('counterfactuals') && runPythonFn) {
      cfResult = await buildCounterfactualScenarios(accident, portraitScore, activeData, runPythonFn)
    }

    // ── 组装结果 ───────────────────────────────────────────────────
    const result = {
      accident: {
        id: accident.id,
        事故名称: accident.事故名称,
        涉事单位: accident.涉事单位,
        发生时间: accident.时间,
        省份: accident.省份,
        事故类型: accident.事故类型,
        事故等级: accident.事故等级,
        行业: accident.行业,
        工艺设备: accident.工艺设备,
        单元操作: accident.单元操作,
        工艺操作: accident.工艺操作,
        运营阶段: accident.运营阶段,
        化工工艺: accident.化工工艺,
        经济损失: formatEconomicLoss(accident.经济损失),
        死亡人数: accident.死亡人数,
        受伤人数: accident.受伤人数,
        网址: accident.网址
      },
      chain: [
        accident.化工工艺 ? { type: '化工工艺', value: accident.化工工艺 } : null,
        accident.运营阶段 ? { type: '运营阶段', value: accident.运营阶段 } : null,
        accident.工艺操作 ? { type: '工艺操作', value: accident.工艺操作 } : null,
        accident.单元操作 ? { type: '单元操作', value: accident.单元操作 } : null,
        accident.工艺设备 ? { type: '工艺设备', value: accident.工艺设备 } : null,
        accident.间接原因 ? { type: '间接原因', value: accident.间接原因 } : null,
        accident.直接原因 ? { type: '直接原因', value: accident.直接原因 } : null,
        { type: '事故', value: accident.事故名称 }
      ].filter(Boolean),
      factors: [
        { label: '工艺设备', values: uniqueValues([accident.工艺设备]) },
        { label: '单元操作', values: uniqueValues([accident.单元操作]) },
        { label: '工艺操作', values: uniqueValues([accident.工艺操作]) },
        { label: '运营阶段', values: uniqueValues([accident.运营阶段]) },
        { label: '化工工艺', values: uniqueValues([accident.化工工艺]) },
        { label: '行业', values: uniqueValues([accident.行业]) },
        { label: '省份', values: uniqueValues([accident.省份]) }
      ].filter((item) => item.values.length > 0),
      riskAssessment: {
        severityScore,
        recurrenceScore,
        portraitScore,
        portraitScoreV1,
        portraitScoreV2: portraitScore,
        riskLevel: getRiskLevel(portraitScore),
        riskLevelV1: getRiskLevelLegacy(portraitScoreV1),
        riskLevelV2: getRiskLevel(portraitScore),
        deaths: accident.死亡人数,
        injuries: accident.受伤人数,
        economicLoss: formatEconomicLoss(accident.经济损失),
        sameTypeCount,
        sameDirectCount,
        note: '案例风险画像分用于辅助比较同类事故的严重度和复发倾向，不用于正式风险分级'
      },
      intervention,
      accimapLevels: accimapLevelNames,
      accimapImportance,
      bnInference,
      bnIntervention,
      sensorEvidenceState,
      similarAccimap,
      validationSummary,
      performanceSummary,
      accimapConfidence,
      counterfactuals: cfResult.scenarios || [],
      bestIntervention: cfResult.bestIntervention,
      relatedAccidents,
      evidence: {
        topDirectCauses: collectValues(activeData.filter((item) => item.事故类型 === accident.事故类型), '直接原因'),
        topIndirectCauses: collectValues(activeData.filter((item) => item.事故类型 === accident.事故类型), '间接原因')
      }
    }

    return result
  } finally {
    releaseSlot()
  }
}

/**
 * 启动时预热缓存：预计算所有事故的 trace 结果
 * @param {Function} getAllAccidents - 获取全部事故数据的函数 * @param {Function} runPythonService - Python 服务调用函数
 * @returns {Promise<number>} - 成功预计算的事故数量
 */
export async function warmUpTraceCache(getAllAccidents, runPythonService, maxCount = 0) {
  const allAccidents = getAllAccidents()
  if (!allAccidents.length || maxCount <= 0) {
    console.log(`[traceService] Trace cache warm-up skipped (lazy mode), ${allAccidents.length} accidents available`)
    return 0
  }

  // 按严重度排序，只预热 Top-N
  const ranked = [...allAccidents].sort((a, b) => {
    const scoreA = (a.死亡人数 || 0) * 20 + (a.受伤人数 || 0) * 5 + (a.事故等级 === '重大事故' ? 50 : a.事故等级 === '较大事故' ? 20 : 0)
    const scoreB = (b.死亡人数 || 0) * 20 + (b.受伤人数 || 0) * 5 + (b.事故等级 === '重大事故' ? 50 : b.事故等级 === '较大事故' ? 20 : 0)
    return scoreB - scoreA
  })
  const accidents = ranked.slice(0, maxCount)

  console.log(`[traceService] Warming up trace cache for top ${accidents.length}/${allAccidents.length} accidents...`)
  const startTime = Date.now()
  let successCount = 0

  for (const accident of accidents) {
    try {
      const result = await buildFullTrace(accident.id, {
        runPythonService,
        getAllAccidents
      })
      if (result) successCount++
    } catch (e) {
      console.warn(`[traceService] Warm-up failed for accident ${accident.id}:`, e.message)
    }
  }

  const elapsed = Date.now() - startTime
  console.log(`[traceService] Cache warm-up complete: ${successCount}/${accidents.length} in ${elapsed}ms`)
  return successCount
}

/**
 * 将事故的系统映射致因集与参考案例的专家标注致因集做对比验证
 * @param {Object} accident - 事故数据对象
 * @param {Object} referenceCase - 参考案例（含 annotatedCauses 数组） * @returns {Object} - { precision, recall, f1, levelCoverage, truePositives,
 *   systemCauseCount, referenceCauseCount, systemCauses, referenceCauses }
 */
export function validateAccimapMapping(accident, referenceCase) {
  // 提取系统映射的致因编号集合
  const accimapCauses = accident.accimapCauses
    || accident.payload?.accimapCauses
    || accident.accimap_causes
    || []
  const systemCausesNormalized = (Array.isArray(accimapCauses) ? accimapCauses : [])
    .map(c => {
      if (typeof c === 'object' && c !== null) {
        return Number(c.num || c.causeNum || c.number || 0)
      }
      return Number(c)
    })
    .filter(n => n > 0 && n <= 30)
  const systemCauses = new Set(systemCausesNormalized)

  // 参考案例的专家标注致因集
  const referenceCauses = new Set(
    (referenceCase.annotatedCauses || []).map(Number).filter(n => n > 0 && n <= 30)
  )

  // 计算 Precision / Recall / F1
  let truePositives = 0
  for (const cause of systemCauses) {
    if (referenceCauses.has(cause)) truePositives++
  }
  const precision = systemCauses.size > 0 ? truePositives / systemCauses.size : 0
  const recall = referenceCauses.size > 0 ? truePositives / referenceCauses.size : 0
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0

  // 六层覆盖度：系统覆盖的层级 / 参考案例涉及的层级
  const getLevelIdForCause = (num) => {
    const cause = SECONDARY_CAUSES.find(c => c.num === num)
    return cause ? cause.levelId : null
  }

  const systemLevels = new Set(
    [...systemCauses].map(getLevelIdForCause).filter(Boolean)
  )
  const referenceLevels = new Set(
    [...referenceCauses].map(getLevelIdForCause).filter(Boolean)
  )
  const levelCoverage = referenceLevels.size > 0
    ? [...referenceLevels].filter(l => systemLevels.has(l)).length / referenceLevels.size
    : 0

  return {
    precision: Math.round(precision * 1000) / 1000,
    recall: Math.round(recall * 1000) / 1000,
    f1: Math.round(f1 * 1000) / 1000,
    levelCoverage: Math.round(levelCoverage * 1000) / 1000,
    truePositives,
    systemCauseCount: systemCauses.size,
    referenceCauseCount: referenceCauses.size,
    systemCauses: [...systemCauses],
    referenceCauses: [...referenceCauses]
  }
}
