/**
 * 基于案例推理 (CBR) 的画像评分 - Aamodt & Plaza (1994) 经典四步循环
 * 输入: 单个事故 + 历史事故集 → 输出: portraitScore
 */
import { normalizeText } from '../../utils/dataFormat.js'

const FEATURE_FIELDS = [
  { field: '事故类型',  weight: 3 },
  { field: '工艺设备',  weight: 2 },
  { field: '运营阶段',  weight: 2 },
  { field: '工艺操作',  weight: 1 },
  { field: '化工工艺',  weight: 1 },
  { field: '行业',      weight: 1 }
]

function buildFeatureVector(accident = {}) {
  return FEATURE_FIELDS.map(({ field, weight }) => ({
    field, weight, value: normalizeText(accident[field])
  }))
}

function overlapRatio(target, candidate) {
  let weightedMatch = 0
  let weightedTotal = 0
  target.forEach((feat) => {
    weightedTotal += feat.weight
    if (feat.value && candidate.find((c) => c.field === feat.field && c.value === feat.value)) {
      weightedMatch += feat.weight
    }
  })
  return weightedTotal > 0 ? weightedMatch / weightedTotal : 0
}

function localSimilarity(target, candidate) {
  const tokensA = new Set(normalizeText(target.事故名称).split(/\s+/).filter(Boolean))
  const tokensB = new Set(normalizeText(candidate.事故名称).split(/\s+/).filter(Boolean))
  const union = new Set([...tokensA, ...tokensB])
  if (union.size === 0) return 0
  let intersect = 0
  tokensA.forEach((t) => { if (tokensB.has(t)) intersect += 1 })
  return intersect / union.size
}

export function buildCbrPortrait({ accident, allAccidents = [] } = {}) {
  if (!accident) return { portraitScore: 0, similarCases: [] }
  const targetFeatures = buildFeatureVector(accident)
  const candidateFeatures = allAccidents
    .filter((item) => item && item.id !== accident.id)
    .map((c) => ({ candidate: c, features: buildFeatureVector(c) }))
  const ranked = candidateFeatures
    .map(({ candidate, features }) => {
      const fieldSim = overlapRatio(targetFeatures, features)
      const nameSim = localSimilarity(accident, candidate)
      return { candidate, similarity: fieldSim * 0.8 + nameSim * 0.2 }
    })
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 5)
  const avgSimilarity = ranked.length > 0
    ? ranked.reduce((sum, item) => sum + item.similarity, 0) / ranked.length
    : 0
  const reuseScore = Math.round(avgSimilarity * 100)
  const severityComponent = Math.min(60, Math.round((Number(accident.死亡人数 || 0) * 8) + (Number(accident.受伤人数 || 0) * 2)))
  const portraitScore = Math.min(100, Math.round(severityComponent * 0.55 + reuseScore * 0.45))
  return {
    portraitScore,
    reuseScore,
    severityComponent,
    avgSimilarity: Number(avgSimilarity.toFixed(4)),
    similarCases: ranked.map(({ candidate, similarity }) => ({
      accidentId: candidate.id,
      accidentName: candidate['事故名称'] || '',
      similarity: Number(similarity.toFixed(4))
    }))
  }
}
