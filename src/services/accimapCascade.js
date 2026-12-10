import { learnTransferMatrix, simulateIntervention as simulateInterventionV2 } from '@/services/cascade/transferProbability'
import { ALGO_MODE } from '@shared/config/algorithmConfig.js'
import { ACCIMAP_LEVEL_WEIGHT } from '@shared/config/accimapLevels.js'

// v1.2（C1）：层级权重统一从 shared/config/accimapLevels.js 导入
// 原 LEVEL_WEIGHT 常量已迁移至 ACCIMAP_LEVEL_WEIGHT，避免与 accimapInference.js / accimapLayers.js 三处定义不一致
const LEVEL_WEIGHT = ACCIMAP_LEVEL_WEIGHT

const clamp = (value, min = 0, max = 100) => Math.min(max, Math.max(min, value))

const toSafeNumber = (value) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  const n = Number(String(value ?? '').replace(/[^\d.-]/g, ''))
  return Number.isFinite(n) ? n : 0
}

const buildPathCombinations = (levelBuckets) => {
  const levels = Object.keys(levelBuckets).map(Number).sort((a, b) => b - a)
  if (levels.length < 2) {
    return []
  }

  let combinations = [[]]
  levels.forEach((levelId) => {
    const candidates = (levelBuckets[levelId] || []).slice(0, 3)
    if (candidates.length === 0) {
      return
    }
    const next = []
    combinations.forEach((combo) => {
      candidates.forEach((cause) => {
        next.push([...combo, cause])
      })
    })
    combinations = next.slice(0, 30)
  })
  return combinations
}

const getPathWeight = (pathItems) => {
  if (!Array.isArray(pathItems) || pathItems.length === 0) {
    return 0
  }
  const total = pathItems.reduce((sum, item) => {
    const levelWeight = LEVEL_WEIGHT[item.levelId] || 1
    const confidence = typeof item.confidence === 'number' ? item.confidence : 0.6
    return sum + levelWeight * confidence
  }, 0)
  return total / pathItems.length
}

export function extractWaterfallPaths(accidents = [], { topK = 20 } = {}) {
  const pathMap = new Map()
  const totalCount = Math.max(1, accidents.length)

  accidents.forEach((accident) => {
    const causes = Array.isArray(accident?.accimapCauseRecords) ? accident.accimapCauseRecords : []
    if (causes.length < 2) {
      return
    }

    const levelBuckets = {}
    causes.forEach((cause) => {
      if (!cause?.levelId || !cause?.num) return
      if (!levelBuckets[cause.levelId]) levelBuckets[cause.levelId] = []
      levelBuckets[cause.levelId].push(cause)
    })

    const pathCombinations = buildPathCombinations(levelBuckets)
    const severity = toSafeNumber(accident.severityScore)

    pathCombinations.forEach((pathItems) => {
      const key = pathItems.map((item) => `${item.levelId}:${item.num}`).join('->')
      const label = pathItems.map((item) => `L${item.levelId}:${item.label || item.num}`).join(' -> ')
      if (!pathMap.has(key)) {
        pathMap.set(key, {
          key,
          label,
          pathItems,
          count: 0,
          accidentIds: new Set(),
          severityTotal: 0,
          weightTotal: 0
        })
      }
      const bucket = pathMap.get(key)
      bucket.count += 1
      bucket.accidentIds.add(accident.id)
      bucket.severityTotal += severity
      bucket.weightTotal += getPathWeight(pathItems)
    })
  })

  return [...pathMap.values()]
    .map((entry) => {
      const sampleCount = entry.accidentIds.size
      const avgSeverity = sampleCount > 0 ? entry.severityTotal / sampleCount : 0
      const avgWeight = entry.count > 0 ? entry.weightTotal / entry.count : 0
      const coverage = sampleCount / totalCount
      const cascadeScore = clamp(Math.round(avgSeverity * 0.55 + coverage * 100 * 0.25 + avgWeight * 100 * 0.2))
      return {
        key: entry.key,
        label: entry.label,
        pathItems: entry.pathItems,
        sampleCount,
        count: entry.count,
        coverage: Number((coverage * 100).toFixed(1)),
        avgSeverity: Math.round(avgSeverity),
        cascadeScore,
        confidence: clamp(Math.round((sampleCount / 6) * 100))
      }
    })
    .sort((a, b) => b.cascadeScore - a.cascadeScore || b.sampleCount - a.sampleCount)
    .slice(0, topK)
}

export function simulateInterventionImpactLegacy(accidents = [], secondaryCauseMap = new Map(), { topK = 10 } = {}) {
  const contribution = new Map()
  let baseline = 0

  accidents.forEach((accident) => {
    const severity = toSafeNumber(accident.severityScore)
    const causes = Array.isArray(accident?.accimapCauseRecords) ? accident.accimapCauseRecords : []
    causes.forEach((cause) => {
      const levelWeight = LEVEL_WEIGHT[cause.levelId] || 1
      const confidence = typeof cause.confidence === 'number' ? cause.confidence : 0.6
      const score = severity * levelWeight * confidence
      baseline += score
      contribution.set(cause.num, (contribution.get(cause.num) || 0) + score)
    })
  })

  const safeBaseline = baseline <= 0 ? 1 : baseline
  return [...contribution.entries()]
    .map(([causeNum, score]) => {
      const meta = secondaryCauseMap.get(causeNum) || {}
      const reduction = clamp((score / safeBaseline) * 100, 0, 100)
      return {
        causeNum,
        label: meta.label || `Cause-${causeNum}`,
        levelId: meta.levelId || null,
        impactScore: Math.round(score),
        reductionPct: Number(reduction.toFixed(2))
      }
    })
    .sort((a, b) => b.reductionPct - a.reductionPct || b.impactScore - a.impactScore)
    .slice(0, topK)
}

export function simulateInterventionImpact(accidents = [], secondaryCauseMap = new Map(), { topK = 10 } = {}) {
  if (ALGO_MODE.cascade === 'v1_hardcoded') return simulateInterventionImpactLegacy(accidents, secondaryCauseMap, { topK })
  try {
    const transfer = learnTransferMatrix(accidents)
    const baseline = simulateInterventionImpactLegacy(accidents, secondaryCauseMap, { topK })
    return baseline.map((row) => {
      const v2 = simulateInterventionV2({ transfer, baselineScore: row.impactScore, targetLevel: row.levelId, multiplier: 0.5 })
      return {
        ...row,
        impactScoreV2: v2.score,
        deltaV2: v2.delta,
        transferProbability: v2.avgProb
      }
    })
  } catch (e) {
    return simulateInterventionImpactLegacy(accidents, secondaryCauseMap, { topK })
  }
}

export function buildWaterfallSnapshot(accidents = [], secondaryCauseMap = new Map(), options = {}) {
  const paths = extractWaterfallPaths(accidents, options)
  const interventions = simulateInterventionImpact(accidents, secondaryCauseMap, options)
  return {
    generatedAt: new Date().toISOString(),
    accidentCount: accidents.length,
    paths,
    interventions
  }
}
