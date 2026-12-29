import { findSimilarByBm25 } from '../../../shared/services/similarity/bm25Similarity.js'
import { computeSemanticSimilarities } from './embeddingCache.js'

const STRUCTURED_FIELDS = Object.freeze([
  '事故类型',
  '工艺设备',
  '工艺操作',
  '运营阶段',
  '化工工艺',
  '行业'
])

function normalizedText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
}

function structuredScore(left = {}, right = {}) {
  let available = 0
  let matched = 0
  for (const field of STRUCTURED_FIELDS) {
    const leftValue = normalizedText(left[field])
    const rightValue = normalizedText(right[field])
    if (!leftValue || !rightValue) continue
    available += 1
    if (leftValue === rightValue || leftValue.includes(rightValue) || rightValue.includes(leftValue)) {
      matched += 1
    }
  }
  return available > 0 ? matched / available : 0
}

function clamp01(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.max(0, Math.min(1, number))
}

export async function retrieveSimilarCases(queryAccident, accidents = [], options = {}) {
  if (!queryAccident) {
    return {
      status: 'data-insufficient',
      method: 'none',
      scoreKind: 'ranking-score',
      items: [],
      limitations: ['缺少待检索事故。']
    }
  }

  const queryId = String(queryAccident.id ?? '')
  const candidates = accidents.filter((item) => String(item?.id ?? '') !== queryId)
  if (candidates.length === 0) {
    return {
      status: 'data-insufficient',
      method: 'none',
      scoreKind: 'ranking-score',
      items: [],
      limitations: ['没有可比较的历史事故案例。']
    }
  }

  const limit = Math.max(1, Math.min(100, Number(options.limit) || 10))
  const bm25Items = findSimilarByBm25({
    accident: queryAccident,
    allAccidents: candidates,
    limit: candidates.length
  })
  const bm25ById = new Map(bm25Items.map((item) => [String(item.accidentId), clamp01(item.similarityScore)]))
  const semanticById = new Map()
  const limitations = []
  let semanticAvailable = false

  if (typeof options.runPythonService === 'function') {
    try {
      const semanticSims = await computeSemanticSimilarities(queryAccident, candidates, {
        runPythonService: options.runPythonService
      })
      if (Array.isArray(semanticSims) && semanticSims.length === candidates.length) {
        candidates.forEach((candidate, index) => {
          semanticById.set(String(candidate.id ?? ''), clamp01(semanticSims[index]))
        })
        semanticAvailable = true
      } else {
        limitations.push('SBERT 返回维度与候选案例不一致，未计入排序。')
      }
    } catch (error) {
      limitations.push('SBERT 服务暂不可用，当前排序已降级为 BM25 和结构化特征。')
    }
  } else {
    limitations.push('SBERT 服务未启用，当前排序仅使用 BM25 和结构化特征。')
  }

  const fusionMode = options.fusionMode === 'linear' ? 'linear' : 'rrf'
  const weights = semanticAvailable
    ? { bm25: 0.4, sbert: 0.35, structured: 0.25 }
    : { bm25: 0.4 / 0.65, sbert: 0, structured: 0.25 / 0.65 }

  function rankMap(scoreById) {
    return new Map(
      [...scoreById.entries()]
        .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
        .map(([id], index) => [id, index + 1])
    )
  }
  const structuredById = new Map(candidates.map((candidate) => [String(candidate.id ?? ''), structuredScore(queryAccident, candidate)]))
  const bm25Ranks = rankMap(bm25ById)
  const sbertRanks = rankMap(semanticById)
  const structuredRanks = rankMap(structuredById)
  const rrfK = 60

  const items = candidates.map((candidate) => {
    const id = String(candidate.id ?? '')
    const components = {
      bm25: Number((bm25ById.get(id) || 0).toFixed(4)),
      sbert: Number((semanticById.get(id) || 0).toFixed(4)),
      structured: Number((structuredById.get(id) || 0).toFixed(4))
    }
    const linear = clamp01(
      components.bm25 * weights.bm25 +
      components.sbert * weights.sbert +
      components.structured * weights.structured
    )
    const rrf = (1 / (rrfK + (bm25Ranks.get(id) || candidates.length)))
      + (semanticAvailable ? 1 / (rrfK + (sbertRanks.get(id) || candidates.length)) : 0)
      + (1 / (rrfK + (structuredRanks.get(id) || candidates.length)))
    const score = fusionMode === 'linear' ? linear : rrf
    return {
      id,
      name: normalizedText(candidate.事故名称) || '未命名事故',
      accidentType: normalizedText(candidate.事故类型) || '未分类',
      score: Number(score.toFixed(4)),
      scoreKind: 'ranking-score',
      components,
      caseRef: `case:${id}`
    }
  })
    .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id))
    .slice(0, limit)
    .map((item, index) => ({ ...item, rank: index + 1 }))

  return {
    status: semanticAvailable ? 'research' : 'partial',
    method: semanticAvailable ? 'bm25+sbert+structured' : 'bm25+structured',
    fusionMode,
    scoreKind: 'ranking-score',
    modelId: 'hybrid-retrieval',
    modelVersion: '1.0.0',
    weights,
    items,
    limitations
  }
}
