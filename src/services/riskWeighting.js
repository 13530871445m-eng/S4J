const EPSILON = 1e-12

export const RISK_DIMENSIONS = [
  {
    key: 'probability',
    label: '历史可能性',
    basis: 'BN 样本内后验或历史风险画像，用于排序，不是设备事故发生概率。'
  },
  {
    key: 'severity',
    label: '后果严重度',
    basis: '依据事故伤亡、经济损失和 CCPS 后果分级，反映后果严重程度。'
  },
  {
    key: 'evidence',
    label: '证据置信度',
    basis: '样本量、相似案例和证据区间，反映结论可复核程度。'
  },
  {
    key: 'trend',
    label: '趋势变化',
    basis: '年度变化或近期活跃度，作为风险抬升修正因子。'
  },
  {
    key: 'causal',
    label: '因果链完整度',
    basis: 'AcciMap 覆盖率、层级完整度和原因置信度，反映系统性致因证据。'
  },
  {
    key: 'hazardLevel',
    label: '重大危险源分级',
    basis: '依据 GB 18218-2018 辨识分级，反映危险源固有风险等级。'
  }
]

export const DEFAULT_AHP_MATRIX = [
  [1, 1, 2, 3, 2, 2],
  [1, 1, 2, 3, 2, 2],
  [1 / 2, 1 / 2, 1, 2, 1, 1],
  [1 / 3, 1 / 3, 1 / 2, 1, 1 / 2, 1 / 2],
  [1 / 2, 1 / 2, 1, 2, 1, 1],
  [1 / 2, 1 / 2, 1, 2, 1, 1]
]

const RI_TABLE = {
  1: 0,
  2: 0,
  3: 0.58,
  4: 0.9,
  5: 1.12,
  6: 1.24,
  7: 1.32,
  8: 1.41,
  9: 1.45
}

const clampScore = (value) => {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.min(100, Math.max(0, number))
}

const round = (value, digits = 4) => Number(Number(value || 0).toFixed(digits))

const dimensionKeys = () => RISK_DIMENSIONS.map((item) => item.key)

export function normalizeRiskDimensionScores(scores = {}) {
  return Object.fromEntries(
    dimensionKeys().map((key) => [key, clampScore(scores[key])])
  )
}

export function normalizeWeights(weights = {}) {
  const entries = dimensionKeys().map((key) => [key, Math.max(0, Number(weights[key]) || 0)])
  const sum = entries.reduce((total, [, value]) => total + value, 0)
  if (sum <= EPSILON) {
    const equal = 1 / entries.length
    return Object.fromEntries(entries.map(([key]) => [key, round(equal, 6)]))
  }

  const normalized = Object.fromEntries(entries.map(([key, value]) => [key, value / sum]))
  const rounded = Object.fromEntries(entries.map(([key]) => [key, round(normalized[key], 6)]))
  const diff = round(1 - Object.values(rounded).reduce((total, value) => total + value, 0), 6)
  const firstKey = entries[0][0]
  rounded[firstKey] = round(rounded[firstKey] + diff, 6)
  return rounded
}

export function calculateAhpWeights(matrix = DEFAULT_AHP_MATRIX) {
  const size = RISK_DIMENSIONS.length
  const safeMatrix = matrix.length === size ? matrix : DEFAULT_AHP_MATRIX
  const geometricMeans = safeMatrix.map((row) => {
    const product = row.reduce((total, value) => total * Math.max(EPSILON, Number(value) || EPSILON), 1)
    return Math.pow(product, 1 / size)
  })
  const rawWeights = normalizeWeights(Object.fromEntries(
    dimensionKeys().map((key, index) => [key, geometricMeans[index]])
  ))
  const weightValues = dimensionKeys().map((key) => rawWeights[key])
  const aw = safeMatrix.map((row) => row.reduce((sum, value, index) => sum + value * weightValues[index], 0))
  const lambdas = aw.map((value, index) => value / Math.max(EPSILON, weightValues[index]))
  const lambdaMax = lambdas.reduce((sum, value) => sum + value, 0) / size
  const ci = size > 1 ? (lambdaMax - size) / (size - 1) : 0
  const ri = RI_TABLE[size] || 1.12
  const cr = ri > 0 ? ci / ri : 0

  return {
    weights: rawWeights,
    matrix: safeMatrix,
    consistency: {
      lambdaMax: round(lambdaMax),
      ci: round(Math.max(0, ci)),
      cr: round(Math.max(0, cr))
    },
    basis: 'AHP 专家判断矩阵：历史可能性与严重度最高，证据置信度、因果链完整度和重大危险源分级次之，趋势变化作为修正因子。'
  }
}

export function calculateEntropyWeights(rows = [], fallbackWeights = calculateAhpWeights().weights) {
  const normalizedRows = (Array.isArray(rows) ? rows : [])
    .map(normalizeRiskDimensionScores)
    .filter((row) => dimensionKeys().some((key) => row[key] > 0))
  const sampleCount = normalizedRows.length
  const fallback = normalizeWeights(fallbackWeights)

  if (sampleCount < 3) {
    return {
      weights: fallback,
      entropies: Object.fromEntries(dimensionKeys().map((key) => [key, 1])),
      divergences: Object.fromEntries(dimensionKeys().map((key) => [key, 0])),
      usedFallback: true,
      reason: '样本数少于 3，客观熵权不稳定，回退到 AHP 权重。',
      sampleCount
    }
  }

  const k = 1 / Math.log(sampleCount)
  const entropies = {}
  const divergences = {}

  dimensionKeys().forEach((key) => {
    const values = normalizedRows.map((row) => row[key])
    const sum = values.reduce((total, value) => total + value, 0)
    if (sum <= EPSILON) {
      entropies[key] = 1
      divergences[key] = 0
      return
    }

    const entropy = -k * values.reduce((total, value) => {
      const p = value / sum
      return p > EPSILON ? total + p * Math.log(p) : total
    }, 0)
    entropies[key] = Math.min(1, Math.max(0, entropy))
    divergences[key] = Math.max(0, 1 - entropies[key])
  })

  const divergenceSum = Object.values(divergences).reduce((total, value) => total + value, 0)
  if (divergenceSum <= EPSILON) {
    return {
      weights: fallback,
      entropies: Object.fromEntries(dimensionKeys().map((key) => [key, round(entropies[key])])),
      divergences: Object.fromEntries(dimensionKeys().map((key) => [key, 0])),
      usedFallback: true,
      reason: '各维度区分度不足，客观熵权退化，回退到 AHP 权重。',
      sampleCount
    }
  }

  return {
    weights: normalizeWeights(divergences),
    entropies: Object.fromEntries(dimensionKeys().map((key) => [key, round(entropies[key])])),
    divergences: Object.fromEntries(dimensionKeys().map((key) => [key, round(divergences[key])])),
    usedFallback: false,
    reason: '熵权法依据当前样本维度离散度自动赋权。',
    sampleCount
  }
}

export function combineRiskWeights(subjectiveWeights, objectiveWeights, subjectiveRatio = 0.6) {
  const ratio = Math.min(1, Math.max(0, Number(subjectiveRatio)))
  const subjective = normalizeWeights(subjectiveWeights)
  const objective = normalizeWeights(objectiveWeights)
  return normalizeWeights(Object.fromEntries(
    dimensionKeys().map((key) => [key, subjective[key] * ratio + objective[key] * (1 - ratio)])
  ))
}

export function buildRiskWeightingProfile(rows = [], options = {}) {
  const subjectiveRatio = Number.isFinite(Number(options.subjectiveRatio)) ? Number(options.subjectiveRatio) : 0.6
  const ahp = calculateAhpWeights(options.ahpMatrix || DEFAULT_AHP_MATRIX)
  const entropy = calculateEntropyWeights(rows, ahp.weights)
  const combinedWeights = entropy.usedFallback
    ? ahp.weights
    : combineRiskWeights(ahp.weights, entropy.weights, subjectiveRatio)

  return {
    dimensions: RISK_DIMENSIONS,
    sampleCount: entropy.sampleCount,
    subjectiveRatio: entropy.usedFallback ? 1 : subjectiveRatio,
    objectiveRatio: entropy.usedFallback ? 0 : round(1 - subjectiveRatio, 4),
    method: entropy.usedFallback ? 'AHP expert baseline' : `AHP ${round(subjectiveRatio, 2)} + entropy ${round(1 - subjectiveRatio, 2)}`,
    formula: '综合风险分 = Σ(归一化维度分 × 组合权重)',
    ahp,
    entropy,
    combinedWeights,
    explanation: entropy.usedFallback
      ? `${entropy.reason} 当前采用可解释 AHP 专家基线。`
      : '主观权重来自 AHP 安全工程判断矩阵，客观权重来自当前样本熵权法，二者组合用于综合风险评分。'
  }
}

export function scoreRiskDimensions(scores = {}, weights = calculateAhpWeights().weights) {
  const normalizedScores = normalizeRiskDimensionScores(scores)
  const normalizedWeights = normalizeWeights(weights)
  const contributions = RISK_DIMENSIONS.map((dimension) => {
    const value = normalizedScores[dimension.key]
    const weight = normalizedWeights[dimension.key]
    return {
      key: dimension.key,
      label: dimension.label,
      value,
      weight,
      contribution: round(value * weight, 4)
    }
  })
  const score = contributions.reduce((sum, item) => sum + item.contribution, 0)
  return {
    score: Math.round(clampScore(score)),
    rawScore: round(score, 4),
    dimensions: normalizedScores,
    weights: normalizedWeights,
    contributions
  }
}

const rankByWeightedScore = (items, weights) => [...items]
  .map((item, index) => ({
    ...item,
    _index: index,
    _score: scoreRiskDimensions(item.dimensions || item, weights).rawScore
  }))
  .sort((a, b) => b._score - a._score || a._index - b._index)

export function analyzeWeightSensitivity(items = [], weights = calculateAhpWeights().weights, options = {}) {
  const safeItems = (Array.isArray(items) ? items : [])
    .filter((item) => item?.id != null)
    .map((item) => ({
      id: String(item.id),
      dimensions: normalizeRiskDimensionScores(item.dimensions || item)
    }))
  if (safeItems.length === 0) {
    return {
      topK: 0,
      baselineTopIds: [],
      minTopKOverlap: 0,
      averageTopKOverlap: 0,
      scenarios: []
    }
  }

  const topK = Math.max(1, Math.min(Number(options.topK) || 10, safeItems.length))
  const perturbations = Array.isArray(options.perturbations) && options.perturbations.length > 0
    ? options.perturbations
    : [0.1, 0.2]
  const normalizedWeights = normalizeWeights(weights)
  const baselineTopIds = rankByWeightedScore(safeItems, normalizedWeights)
    .slice(0, topK)
    .map((item) => item.id)
  const baselineSet = new Set(baselineTopIds)

  const scenarios = []
  perturbations.forEach((amount) => {
    dimensionKeys().forEach((key) => {
      [-1, 1].forEach((direction) => {
        const adjusted = {
          ...normalizedWeights,
          [key]: Math.max(0, normalizedWeights[key] * (1 + direction * Math.abs(Number(amount) || 0)))
        }
        const adjustedWeights = normalizeWeights(adjusted)
        const topIds = rankByWeightedScore(safeItems, adjustedWeights)
          .slice(0, topK)
          .map((item) => item.id)
        const overlap = topIds.filter((id) => baselineSet.has(id)).length
        scenarios.push({
          dimension: key,
          direction: direction > 0 ? 'up' : 'down',
          perturbation: round(Math.abs(Number(amount) || 0), 4),
          topIds,
          topKOverlap: round((overlap / topK) * 100, 2)
        })
      })
    })
  })

  const overlaps = scenarios.map((item) => item.topKOverlap)
  return {
    topK,
    baselineTopIds,
    minTopKOverlap: overlaps.length > 0 ? Math.min(...overlaps) : 100,
    averageTopKOverlap: overlaps.length > 0
      ? round(overlaps.reduce((sum, value) => sum + value, 0) / overlaps.length, 2)
      : 100,
    scenarios
  }
}
