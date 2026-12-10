function positiveInteger(value, label) {
  const number = Number(value)
  if (!Number.isInteger(number) || number <= 0) throw new Error(`${label} must be a positive integer`)
  return number
}

function judgmentMap(judgments) {
  if (!Array.isArray(judgments)) throw new TypeError('Retrieval judgments must be an array')
  const result = new Map()
  for (const judgment of judgments) {
    const id = String(judgment?.candidateId ?? '')
    const grade = Number(judgment?.grade)
    if (!id) throw new Error('Retrieval judgment candidateId is required')
    if (!Number.isInteger(grade) || grade < 0 || grade > 3) throw new Error(`Invalid relevance grade for candidate ${id}`)
    if (result.has(id)) throw new Error(`Duplicate retrieval judgment for candidate ${id}`)
    result.set(id, grade)
  }
  return result
}

function rankingIds(ranking) {
  if (!Array.isArray(ranking)) return []
  const result = []
  const seen = new Set()
  for (const item of ranking) {
    const id = String(typeof item === 'object' && item !== null
      ? item.candidateId ?? item.id ?? item.accidentId ?? ''
      : item ?? '')
    if (!id || seen.has(id)) continue
    seen.add(id)
    result.push(id)
  }
  return result
}

function notEvaluable(extra = {}) {
  return { status: 'not-evaluable', value: null, ...extra }
}

export function recallAtK(ranking, judgments, k) {
  const limit = positiveInteger(k, 'Recall cutoff')
  const grades = judgmentMap(judgments)
  const relevantIds = new Set([...grades].filter(([, grade]) => grade >= 2).map(([id]) => id))
  if (relevantIds.size === 0) return notEvaluable({ hits: 0, relevantTotal: 0, k: limit })
  const hits = rankingIds(ranking).slice(0, limit).filter((id) => relevantIds.has(id)).length
  return {
    status: 'evaluable',
    value: hits / relevantIds.size,
    hits,
    relevantTotal: relevantIds.size,
    k: limit
  }
}

function discountedGain(grades) {
  return grades.reduce((sum, grade, index) => sum + ((2 ** grade) - 1) / Math.log2(index + 2), 0)
}

export function ndcgAtK(ranking, judgments, k) {
  const limit = positiveInteger(k, 'nDCG cutoff')
  const grades = judgmentMap(judgments)
  const idealGrades = [...grades.values()].sort((left, right) => right - left).slice(0, limit)
  const idealDcg = discountedGain(idealGrades)
  if (idealDcg === 0) return notEvaluable({ dcg: 0, idealDcg: 0, k: limit })
  const rankedGrades = rankingIds(ranking).slice(0, limit).map((id) => grades.get(id) || 0)
  const dcg = discountedGain(rankedGrades)
  return { status: 'evaluable', value: dcg / idealDcg, dcg, idealDcg, k: limit }
}

function reciprocalRank(ranking, judgments) {
  const grades = judgmentMap(judgments)
  const relevantIds = new Set([...grades].filter(([, grade]) => grade >= 2).map(([id]) => id))
  if (relevantIds.size === 0) return notEvaluable({ firstRelevantRank: null })
  const index = rankingIds(ranking).findIndex((id) => relevantIds.has(id))
  return {
    status: 'evaluable',
    value: index < 0 ? 0 : 1 / (index + 1),
    firstRelevantRank: index < 0 ? null : index + 1
  }
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

export function meanReciprocalRank(cases) {
  if (!Array.isArray(cases)) throw new TypeError('Retrieval cases must be an array')
  const evaluations = cases.map((item, index) => ({
    caseId: String(item?.caseId ?? `case-${index + 1}`),
    result: reciprocalRank(item?.ranking, item?.judgments || [])
  }))
  const evaluable = evaluations.filter((item) => item.result.status === 'evaluable')
  const notEvaluableCaseIds = evaluations.filter((item) => item.result.status !== 'evaluable').map((item) => item.caseId)
  if (evaluable.length === 0) {
    return {
      status: 'not-evaluable',
      value: null,
      queryCount: cases.length,
      evaluableCount: 0,
      notEvaluableCount: cases.length,
      notEvaluableCaseIds
    }
  }
  return {
    status: 'evaluable',
    value: mean(evaluable.map((item) => item.result.value)),
    queryCount: cases.length,
    evaluableCount: evaluable.length,
    notEvaluableCount: notEvaluableCaseIds.length,
    notEvaluableCaseIds
  }
}

function summarizeMetric(cases, evaluator) {
  const evaluations = cases.map((item, index) => ({
    caseId: String(item?.caseId ?? `case-${index + 1}`),
    result: evaluator(item)
  }))
  const evaluable = evaluations.filter((item) => item.result.status === 'evaluable')
  const notEvaluableCaseIds = evaluations.filter((item) => item.result.status !== 'evaluable').map((item) => item.caseId)
  return {
    status: evaluable.length > 0 ? 'evaluable' : 'not-evaluable',
    mean: evaluable.length > 0 ? mean(evaluable.map((item) => item.result.value)) : null,
    queryCount: cases.length,
    evaluableCount: evaluable.length,
    notEvaluableCount: notEvaluableCaseIds.length,
    notEvaluableCaseIds
  }
}

function summarizeGroup(cases) {
  const recallAt5 = summarizeMetric(cases, (item) => recallAtK(item?.ranking, item?.judgments || [], 5))
  const recallAt10 = summarizeMetric(cases, (item) => recallAtK(item?.ranking, item?.judgments || [], 10))
  const ndcgAt10 = summarizeMetric(cases, (item) => ndcgAtK(item?.ranking, item?.judgments || [], 10))
  const mrrResult = meanReciprocalRank(cases)
  const mrr = { ...mrrResult, mean: mrrResult.value }
  delete mrr.value
  return {
    queryCount: cases.length,
    recallAt5,
    recallAt10,
    ndcgAt10,
    mrr,
    notEvaluableCaseIds: [...new Set([
      ...recallAt5.notEvaluableCaseIds,
      ...recallAt10.notEvaluableCaseIds,
      ...ndcgAt10.notEvaluableCaseIds,
      ...mrr.notEvaluableCaseIds
    ])].sort()
  }
}

function groupBy(cases, key) {
  const groups = new Map()
  for (const item of cases) {
    const value = String(item?.[key] || '未分类')
    if (!groups.has(value)) groups.set(value, [])
    groups.get(value).push(item)
  }
  return Object.fromEntries([...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right, 'zh-CN'))
    .map(([value, items]) => [value, summarizeGroup(items)]))
}

export function summarizeRetrievalMetrics(cases) {
  if (!Array.isArray(cases)) throw new TypeError('Retrieval cases must be an array')
  return {
    overall: summarizeGroup(cases),
    byAccidentType: groupBy(cases, 'accidentType'),
    byDifficulty: groupBy(cases, 'difficulty')
  }
}
