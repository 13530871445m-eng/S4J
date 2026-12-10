import { characterBigramDice } from './textMatch.js'

const NODE_TYPES = new Set([
  'condition',
  'direct_cause',
  'management_cause',
  'organization_cause',
  'external_cause',
  'event',
  'consequence'
])
const CAUSE_NODE_TYPES = new Set([
  'condition',
  'direct_cause',
  'management_cause',
  'organization_cause',
  'external_cause'
])

function nodeId(node, index, prefix) {
  return String(node?.id ?? `${prefix}-${index + 1}`)
}

function evidenceSignature(item) {
  if (!item || typeof item !== 'object') return ''
  const sourceField = String(item.sourceField ?? '')
  const quote = String(item.quote ?? item.text ?? item.exactValue ?? '')
  if (!sourceField || !quote) return ''
  const offsets = Number.isInteger(item.start) && Number.isInteger(item.end)
    ? `${item.start}:${item.end}`
    : ''
  return `${sourceField}\u0000${offsets}\u0000${quote}`
}

function hasExactEvidenceMatch(predicted, reference) {
  const referenceKeys = new Set((reference?.evidence || []).map(evidenceSignature).filter(Boolean))
  return (predicted?.evidence || []).some((item) => referenceKeys.has(evidenceSignature(item)))
}

export function matchTraceNodes(predicted, reference, options = {}) {
  if (!Array.isArray(predicted) || !Array.isArray(reference)) throw new TypeError('Trace nodes must be arrays')
  const threshold = Number(options.threshold ?? 0.75)
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) throw new Error('Trace match threshold must be between 0 and 1')
  const candidates = []
  for (let predictedIndex = 0; predictedIndex < predicted.length; predictedIndex += 1) {
    const predictedNode = predicted[predictedIndex]
    if (!NODE_TYPES.has(predictedNode?.nodeType)) continue
    for (let referenceIndex = 0; referenceIndex < reference.length; referenceIndex += 1) {
      const referenceNode = reference[referenceIndex]
      if (predictedNode.nodeType !== referenceNode?.nodeType) continue
      if (hasExactEvidenceMatch(predictedNode, referenceNode)) {
        candidates.push({ predictedIndex, referenceIndex, score: 1, method: 'exact-evidence' })
        continue
      }
      const score = characterBigramDice(predictedNode.label, referenceNode.label)
      if (score >= threshold) candidates.push({ predictedIndex, referenceIndex, score, method: 'text-dice' })
    }
  }
  candidates.sort((left, right) => right.score - left.score
    || (left.method === right.method ? 0 : left.method === 'exact-evidence' ? -1 : 1)
    || left.predictedIndex - right.predictedIndex
    || left.referenceIndex - right.referenceIndex)

  const usedPredicted = new Set()
  const usedReference = new Set()
  const matches = []
  for (const candidate of candidates) {
    if (usedPredicted.has(candidate.predictedIndex) || usedReference.has(candidate.referenceIndex)) continue
    usedPredicted.add(candidate.predictedIndex)
    usedReference.add(candidate.referenceIndex)
    matches.push({
      ...candidate,
      predictedId: nodeId(predicted[candidate.predictedIndex], candidate.predictedIndex, 'predicted'),
      referenceId: nodeId(reference[candidate.referenceIndex], candidate.referenceIndex, 'reference')
    })
  }
  matches.sort((left, right) => left.predictedIndex - right.predictedIndex)
  return {
    matches,
    unmatchedPredictedIds: predicted
      .map((node, index) => ({ id: nodeId(node, index, 'predicted'), index }))
      .filter((item) => !usedPredicted.has(item.index))
      .map((item) => item.id),
    unmatchedReferenceIds: reference
      .map((node, index) => ({ id: nodeId(node, index, 'reference'), index }))
      .filter((item) => !usedReference.has(item.index))
      .map((item) => item.id)
  }
}

function hasSupportedEvidence(node, sourceFields) {
  if (!sourceFields || typeof sourceFields !== 'object') return false
  if (!Array.isArray(node?.evidence) || node.evidence.length === 0) return false
  return node.evidence.some((item) => {
    const sourceField = String(item?.sourceField ?? '')
    if (!sourceField || !Object.prototype.hasOwnProperty.call(sourceFields, sourceField)) return false
    const sourceValue = String(sourceFields[sourceField] ?? '')
    const quote = String(item.quote ?? item.text ?? item.exactValue ?? '')
    if (!quote) return false
    if (Number.isInteger(item.start) && Number.isInteger(item.end)) {
      return item.start >= 0 && item.end >= item.start && sourceValue.slice(item.start, item.end) === quote
    }
    return sourceValue.includes(quote)
  })
}

function edgeKey(sourceNodeId, targetNodeId, relationType) {
  return `${sourceNodeId}\u0000${targetNodeId}\u0000${String(relationType || '')}`
}

function evaluateCase(item, threshold) {
  const predictedGraph = item?.predicted || {}
  const referenceGraph = item?.reference || {}
  const predictedNodes = Array.isArray(predictedGraph.nodes) ? predictedGraph.nodes : []
  const referenceNodes = Array.isArray(referenceGraph.nodes) ? referenceGraph.nodes : []
  const matching = matchTraceNodes(predictedNodes, referenceNodes, { threshold })
  const matchedPredictedIndices = new Set(matching.matches.map((match) => match.predictedIndex))
  const matchByPredictedIndex = new Map(matching.matches.map((match) => [match.predictedIndex, match]))
  const predictedCauses = predictedNodes
    .map((node, index) => ({ node, index }))
    .filter(({ node }) => !['event', 'consequence'].includes(node?.nodeType))
  const referenceCauses = referenceNodes
    .map((node, index) => ({ node, index }))
    .filter(({ node }) => CAUSE_NODE_TYPES.has(node?.nodeType))
  const causeMatches = matching.matches.filter((match) => (
    predictedCauses.some((item) => item.index === match.predictedIndex)
    && referenceCauses.some((item) => item.index === match.referenceIndex)
  ))
  const matchedCausePredictedIndices = new Set(causeMatches.map((match) => match.predictedIndex))
  const topHit = (limit) => predictedCauses.slice(0, limit).some((item) => matchedCausePredictedIndices.has(item.index))

  const levels = Array.from({ length: 6 }, () => ({ tp: 0, fp: 0, fn: 0 }))
  for (const { node, index } of predictedCauses) {
    const predictedLevel = Number(node?.levelId)
    const match = matchByPredictedIndex.get(index)
    const referenceNode = match ? referenceNodes[match.referenceIndex] : null
    const referenceLevel = Number(referenceNode?.levelId)
    if (match && CAUSE_NODE_TYPES.has(referenceNode?.nodeType) && predictedLevel === referenceLevel && predictedLevel >= 1 && predictedLevel <= 6) {
      levels[predictedLevel - 1].tp += 1
    } else if (predictedLevel >= 1 && predictedLevel <= 6) {
      levels[predictedLevel - 1].fp += 1
    }
  }
  for (const { node, index } of referenceCauses) {
    const referenceLevel = Number(node?.levelId)
    const match = matching.matches.find((candidate) => candidate.referenceIndex === index)
    const predictedLevel = match ? Number(predictedNodes[match.predictedIndex]?.levelId) : null
    if ((!match || predictedLevel !== referenceLevel) && referenceLevel >= 1 && referenceLevel <= 6) {
      levels[referenceLevel - 1].fn += 1
    }
  }

  const predictedToReference = new Map(matching.matches.map((match) => [match.predictedId, match.referenceId]))
  const referenceEdgeKeys = new Set((referenceGraph.edges || []).map((edge) => edgeKey(edge.sourceNodeId, edge.targetNodeId, edge.relationType)))
  const usedReferenceEdges = new Set()
  let matchedEdges = 0
  for (const edge of predictedGraph.edges || []) {
    const source = predictedToReference.get(String(edge.sourceNodeId))
    const target = predictedToReference.get(String(edge.targetNodeId))
    if (!source || !target) continue
    const key = edgeKey(source, target, edge.relationType)
    if (!referenceEdgeKeys.has(key) || usedReferenceEdges.has(key)) continue
    usedReferenceEdges.add(key)
    matchedEdges += 1
  }

  const supportedPredictedCauses = predictedCauses.filter(({ node }) => hasSupportedEvidence(node, item?.sourceFields)).length
  return {
    caseId: String(item?.caseId ?? ''),
    predictedCauseCount: predictedCauses.length,
    referenceCauseCount: referenceCauses.length,
    matchedCauseCount: causeMatches.length,
    supportedPredictedCauseCount: supportedPredictedCauses,
    unsupportedPredictedCauseCount: predictedCauses.length - supportedPredictedCauses,
    top1Hit: referenceCauses.length > 0 ? topHit(1) : null,
    top3Hit: referenceCauses.length > 0 ? topHit(3) : null,
    top5Hit: referenceCauses.length > 0 ? topHit(5) : null,
    levels,
    predictedEdgeCount: (predictedGraph.edges || []).length,
    referenceEdgeCount: (referenceGraph.edges || []).length,
    matchedEdgeCount: matchedEdges,
    matchedPredictedNodeCount: matchedPredictedIndices.size
  }
}

function metric(value, details = {}) {
  return { status: value == null ? 'not-evaluable' : 'evaluable', value, ...details }
}

function safeRatio(numerator, denominator, emptyValue = null) {
  return denominator > 0 ? numerator / denominator : emptyValue
}

function summarizeEvaluations(evaluations) {
  const totals = evaluations.reduce((result, item) => {
    result.predictedCauses += item.predictedCauseCount
    result.referenceCauses += item.referenceCauseCount
    result.matchedCauses += item.matchedCauseCount
    result.supported += item.supportedPredictedCauseCount
    result.unsupported += item.unsupportedPredictedCauseCount
    result.predictedEdges += item.predictedEdgeCount
    result.referenceEdges += item.referenceEdgeCount
    result.matchedEdges += item.matchedEdgeCount
    item.levels.forEach((level, index) => {
      result.levels[index].tp += level.tp
      result.levels[index].fp += level.fp
      result.levels[index].fn += level.fn
    })
    return result
  }, {
    predictedCauses: 0,
    referenceCauses: 0,
    matchedCauses: 0,
    supported: 0,
    unsupported: 0,
    predictedEdges: 0,
    referenceEdges: 0,
    matchedEdges: 0,
    levels: Array.from({ length: 6 }, () => ({ tp: 0, fp: 0, fn: 0 }))
  })
  const precisionValue = safeRatio(totals.matchedCauses, totals.predictedCauses, totals.referenceCauses > 0 ? 0 : null)
  const recallValue = safeRatio(totals.matchedCauses, totals.referenceCauses)
  const f1Value = precisionValue == null || recallValue == null
    ? null
    : precisionValue + recallValue === 0 ? 0 : (2 * precisionValue * recallValue) / (precisionValue + recallValue)
  const topMetric = (key) => {
    const values = evaluations.map((item) => item[key]).filter((value) => value != null)
    return metric(values.length > 0 ? values.filter(Boolean).length / values.length : null, { evaluableCaseCount: values.length })
  }
  const levelDetails = totals.levels.map((level, index) => {
    const precision = safeRatio(level.tp, level.tp + level.fp, 0)
    const recall = safeRatio(level.tp, level.tp + level.fn, 0)
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall)
    return { levelId: index + 1, ...level, precision, recall, f1 }
  })
  const levelMacro = totals.predictedCauses + totals.referenceCauses > 0
    ? levelDetails.reduce((sum, level) => sum + level.f1, 0) / 6
    : null
  return {
    caseCount: evaluations.length,
    nodePrecision: metric(precisionValue, { numerator: totals.matchedCauses, denominator: totals.predictedCauses }),
    nodeRecall: metric(recallValue, { numerator: totals.matchedCauses, denominator: totals.referenceCauses }),
    nodeF1: metric(f1Value),
    top1HitRate: topMetric('top1Hit'),
    top3HitRate: topMetric('top3Hit'),
    top5HitRate: topMetric('top5Hit'),
    levelMacroF1: metric(levelMacro, { levels: levelDetails }),
    edgePrecision: metric(
      safeRatio(totals.matchedEdges, totals.predictedEdges, totals.referenceEdges > 0 ? 0 : null),
      { numerator: totals.matchedEdges, denominator: totals.predictedEdges }
    ),
    evidenceSupportRate: metric(
      safeRatio(totals.supported, totals.predictedCauses),
      { numerator: totals.supported, denominator: totals.predictedCauses }
    ),
    unsupportedNodeRate: metric(
      safeRatio(totals.unsupported, totals.predictedCauses),
      { numerator: totals.unsupported, denominator: totals.predictedCauses }
    )
  }
}

function grouped(cases, evaluations, key) {
  const groups = new Map()
  cases.forEach((item, index) => {
    const value = String(item?.[key] || '未分类')
    if (!groups.has(value)) groups.set(value, [])
    groups.get(value).push(evaluations[index])
  })
  return Object.fromEntries([...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right, 'zh-CN'))
    .map(([value, items]) => [value, summarizeEvaluations(items)]))
}

export function summarizeTraceMetrics(cases, options = {}) {
  if (!Array.isArray(cases)) throw new TypeError('Trace cases must be an array')
  const threshold = Number(options.threshold ?? 0.75)
  const evaluations = cases.map((item) => evaluateCase(item, threshold))
  return {
    overall: summarizeEvaluations(evaluations),
    byAccidentType: grouped(cases, evaluations, 'accidentType'),
    byDifficulty: grouped(cases, evaluations, 'difficulty')
  }
}

export { CAUSE_NODE_TYPES, NODE_TYPES }
