import { retrieveSimilarCases } from './retrievalService.js'

const CONSEQUENCE_METHOD = 'retrieval-empirical-distribution'

function clamp01(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.max(0, Math.min(1, number))
}

export function wilsonInterval(successes, total, z = 1.96) {
  const n = Number(total)
  if (!Number.isFinite(n) || n <= 0) return { lower: 0, upper: 1, mean: 0 }
  const count = Math.max(0, Math.min(n, Number(successes) || 0))
  const p = count / n
  const z2 = z * z
  const denominator = 1 + z2 / n
  const center = (p + z2 / (2 * n)) / denominator
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n) / denominator
  return {
    lower: Number(Math.max(0, center - margin).toFixed(4)),
    upper: Number(Math.min(1, center + margin).toFixed(4)),
    mean: Number(p.toFixed(4))
  }
}

export function kishEffectiveSampleSize(weights = []) {
  const values = weights.map((value) => Number(value)).filter((value) => Number.isFinite(value) && value > 0)
  if (values.length === 0) return 0
  const sum = values.reduce((total, value) => total + value, 0)
  const sumSq = values.reduce((total, value) => total + value * value, 0)
  return sumSq > 0 ? (sum * sum) / sumSq : 0
}

function rrfKernelWeight(item, index) {
  const rank = Number(item?.rank) > 0 ? Number(item.rank) : index + 1
  return 1 / (60 + rank)
}

function numericSummary(items, field) {
  const values = items.map((item) => Number(item[field])).filter(Number.isFinite)
  if (values.length === 0) return { min: null, max: null, mean: null }
  return {
    min: Math.min(...values),
    max: Math.max(...values),
    mean: Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2))
  }
}

function topValues(items, field, limit = 5) {
  const counts = new Map()
  for (const item of items) {
    const value = String(item?.[field] ?? '').trim()
    if (value) counts.set(value, (counts.get(value) || 0) + 1)
  }
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, limit)
    .map(([value, count]) => ({ value, count }))
}

export async function predictConsequences(accident, options = {}) {
  if (!accident) {
    return {
      status: 'data-insufficient',
      method: CONSEQUENCE_METHOD,
      sampleCount: 0,
      predictions: [],
      limitations: ['缺少事故记录，无法生成后果经验分布。']
    }
  }

  const accidents = Array.isArray(options.accidents) ? options.accidents : []
  const retrievalLimit = Math.max(1, Number(options.limit) || 30)
  const retrieval = options.retrieval
    ? {
      ...options.retrieval,
      items: Array.isArray(options.retrieval.items) ? options.retrieval.items.slice(0, retrievalLimit) : []
    }
    : await retrieveSimilarCases(accident, accidents, {
      runPythonService: options.runPythonService,
      limit: retrievalLimit
    })
  if (retrieval.status === 'pending') {
    return {
      status: 'pending',
      method: CONSEQUENCE_METHOD,
      modelId: 'consequence-baseline',
      modelVersion: '1.0.0',
      sampleCount: 0,
      retrieval,
      predictions: [],
      limitations: [...retrieval.limitations]
    }
  }
  const byId = new Map(accidents.map((item) => [String(item?.id ?? ''), item]))
  const matched = retrieval.items
    .map((item, index) => ({
      rank: item.rank,
      rankingScore: item.score,
      weight: rrfKernelWeight(item, index),
      accident: byId.get(item.id)
    }))
    .filter((item) => item.accident)

  if (matched.length === 0) {
    return {
      status: 'data-insufficient',
      method: CONSEQUENCE_METHOD,
      modelId: 'consequence-baseline',
      modelVersion: '1.0.0',
      sampleCount: 0,
      retrieval,
      predictions: [],
      limitations: [...retrieval.limitations, '没有可用于后果统计的相似案例。']
    }
  }

  const groups = new Map()
  for (const item of matched) {
    const accidentType = String(item.accident.事故类型 || '未分类').trim() || '未分类'
    if (!groups.has(accidentType)) groups.set(accidentType, [])
    groups.get(accidentType).push(item)
  }

  const totalWeight = matched.reduce((sum, item) => sum + item.weight, 0) || 1
  const effectiveSampleSize = kishEffectiveSampleSize(matched.map((item) => item.weight))
  const predictions = [...groups.entries()].map(([accidentType, entries]) => {
    const cases = entries.map((entry) => entry.accident)
    const groupWeight = entries.reduce((sum, entry) => sum + entry.weight, 0)
    const share = groupWeight / totalWeight
    const interval = wilsonInterval(share * effectiveSampleSize, effectiveSampleSize)
    const evidenceRefs = entries.map((entry) => `case:${String(entry.accident.id ?? '')}`)
    return {
      accidentType,
      sampleCount: entries.length,
      effectiveSampleSize: Number(effectiveSampleSize.toFixed(4)),
      scoreKind: 'empirical-consequence-share',
      empiricalShare: Number(share.toFixed(4)),
      shareInterval: { lower: interval.lower, upper: interval.upper },
      intervalMethod: 'kish-wilson',
      observedOutcomes: {
        deaths: numericSummary(cases, '死亡人数'),
        injuries: numericSummary(cases, '受伤人数'),
        severityLevels: topValues(cases, '事故等级')
      },
      mainFactors: {
        directCauses: topValues(cases, '直接原因'),
        indirectCauses: topValues(cases, '间接原因'),
        equipment: topValues(cases, '工艺设备')
      },
      evidenceRefs,
      typicalCases: entries.slice(0, 3).map((entry) => ({
        id: String(entry.accident.id ?? ''),
        name: String(entry.accident.事故名称 ?? '').trim() || '未命名事故',
        rankingScore: clamp01(entry.rankingScore),
        scoreKind: 'ranking-score',
        caseRef: `case:${String(entry.accident.id ?? '')}`
      }))
    }
  }).sort((left, right) =>
    right.empiricalShare - left.empiricalShare || left.accidentType.localeCompare(right.accidentType)
  )

  return {
    status: 'research',
    method: CONSEQUENCE_METHOD,
    modelId: 'consequence-baseline',
    modelVersion: '1.0.0',
    sampleCount: matched.length,
    predictions,
    retrieval,
    limitations: [
      ...retrieval.limitations,
      '经验占比按 RRF 核加权，区间使用 Kish 有效样本量，不代表设备未来事故发生概率。'
    ]
  }
}
