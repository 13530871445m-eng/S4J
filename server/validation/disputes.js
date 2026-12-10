import { canonicalStringify } from './canonical.js'
import { matchTraceNodes } from './metrics/trace.js'
import { validationStableHash } from './sampler.js'

function evidenceFingerprint(evidence) {
  return (Array.isArray(evidence) ? evidence : [])
    .map((item) => canonicalStringify(item))
    .sort()
    .join('\n')
}

function addReason(reasons, reason) {
  const key = canonicalStringify(reason)
  if (!reasons.some((item) => canonicalStringify(item) === key)) reasons.push(reason)
}

function edgeKey(sourceNodeId, targetNodeId, relationType) {
  return `${sourceNodeId}\u0000${targetNodeId}\u0000${String(relationType || '')}`
}

function compareCase(roundA, roundB) {
  const reasons = []
  if (!roundA.informationSufficient || !roundB.informationSufficient) {
    addReason(reasons, { type: 'information-insufficient' })
  }
  const judgmentsA = new Map((roundA.retrievalJudgments || []).map((item) => [String(item.candidateId), item]))
  const judgmentsB = new Map((roundB.retrievalJudgments || []).map((item) => [String(item.candidateId), item]))
  for (const candidateId of [...new Set([...judgmentsA.keys(), ...judgmentsB.keys()])].sort()) {
    const left = judgmentsA.get(candidateId)
    const right = judgmentsB.get(candidateId)
    if (!left || !right) {
      addReason(reasons, { type: 'retrieval-missing', candidateId })
      continue
    }
    if (Math.abs(Number(left.grade) - Number(right.grade)) >= 2) {
      addReason(reasons, { type: 'retrieval-grade', candidateId, roundAGrade: left.grade, roundBGrade: right.grade })
    }
    if (evidenceFingerprint(left.evidence) !== evidenceFingerprint(right.evidence)) {
      addReason(reasons, { type: 'evidence-disagreement', subject: 'retrieval', candidateId })
    }
    if (left.lowCertainty || right.lowCertainty) {
      addReason(reasons, { type: 'low-certainty', subject: 'retrieval', candidateId })
    }
  }

  const nodesA = roundA.trace?.nodes || []
  const nodesB = roundB.trace?.nodes || []
  const matching = matchTraceNodes(nodesA, nodesB)
  if (matching.unmatchedPredictedIds.length > 0 || matching.unmatchedReferenceIds.length > 0) {
    addReason(reasons, {
      type: 'node-missing',
      roundAOnly: matching.unmatchedPredictedIds,
      roundBOnly: matching.unmatchedReferenceIds
    })
  }
  const nodeByAId = new Map(nodesA.map((node) => [String(node.id), node]))
  const nodeByBId = new Map(nodesB.map((node) => [String(node.id), node]))
  const aToB = new Map()
  for (const match of matching.matches) {
    const left = nodesA[match.predictedIndex]
    const right = nodesB[match.referenceIndex]
    aToB.set(String(left.id), String(right.id))
    if (Number(left.levelId) !== Number(right.levelId)) {
      addReason(reasons, {
        type: 'level-disagreement',
        roundANodeId: left.id,
        roundBNodeId: right.id,
        roundALevel: left.levelId,
        roundBLevel: right.levelId
      })
    }
    if (evidenceFingerprint(left.evidence) !== evidenceFingerprint(right.evidence)) {
      addReason(reasons, { type: 'evidence-disagreement', subject: 'node', roundANodeId: left.id, roundBNodeId: right.id })
    }
  }
  for (const node of [...nodesA, ...nodesB]) {
    if (node.lowCertainty) addReason(reasons, { type: 'low-certainty', subject: 'node', nodeId: node.id })
  }

  const edgesA = roundA.trace?.edges || []
  const edgesB = roundB.trace?.edges || []
  const edgeBByKey = new Map(edgesB.map((edge) => [edgeKey(edge.sourceNodeId, edge.targetNodeId, edge.relationType), edge]))
  const matchedBEdgeKeys = new Set()
  for (const edge of edgesA) {
    const source = aToB.get(String(edge.sourceNodeId))
    const target = aToB.get(String(edge.targetNodeId))
    if (!source || !target) continue
    const sameKey = edgeKey(source, target, edge.relationType)
    const reverseKey = edgeKey(target, source, edge.relationType)
    if (edgeBByKey.has(sameKey)) {
      matchedBEdgeKeys.add(sameKey)
      const right = edgeBByKey.get(sameKey)
      if (evidenceFingerprint(edge.evidence) !== evidenceFingerprint(right.evidence)) {
        addReason(reasons, { type: 'evidence-disagreement', subject: 'edge', roundAEdgeId: edge.id, roundBEdgeId: right.id })
      }
    } else if (edgeBByKey.has(reverseKey)) {
      matchedBEdgeKeys.add(reverseKey)
      addReason(reasons, { type: 'reversed-edge', roundAEdgeId: edge.id, roundBEdgeId: edgeBByKey.get(reverseKey).id })
    } else {
      addReason(reasons, { type: 'edge-missing', roundAEdgeId: edge.id })
    }
  }
  for (const edge of edgesB) {
    const key = edgeKey(edge.sourceNodeId, edge.targetNodeId, edge.relationType)
    if (!matchedBEdgeKeys.has(key)) addReason(reasons, { type: 'edge-missing', roundBEdgeId: edge.id })
    if (edge.requiresReview) addReason(reasons, { type: 'low-certainty', subject: 'edge', edgeId: edge.id })
  }
  for (const edge of edgesA) {
    if (edge.requiresReview) addReason(reasons, { type: 'low-certainty', subject: 'edge', edgeId: edge.id })
  }

  void nodeByAId
  void nodeByBId
  return reasons.sort((left, right) => left.type.localeCompare(right.type) || canonicalStringify(left).localeCompare(canonicalStringify(right)))
}

export function findDisputes(roundA, roundB) {
  if (!Array.isArray(roundA) || !Array.isArray(roundB)) throw new TypeError('Annotation rounds must be arrays')
  const casesA = new Map(roundA.map((item) => [String(item.caseId), item]))
  const casesB = new Map(roundB.map((item) => [String(item.caseId), item]))
  const results = []
  for (const caseId of [...new Set([...casesA.keys(), ...casesB.keys()])].sort()) {
    const left = casesA.get(caseId)
    const right = casesB.get(caseId)
    if (!left || !right) {
      results.push({ caseId, reasons: [{ type: 'round-missing', missingRound: left ? 'b' : 'a' }] })
      continue
    }
    const reasons = compareCase(left, right)
    if (reasons.length > 0) results.push({ caseId, reasons })
  }
  return results
}

export function selectReviewCases(cases, disputes, options = {}) {
  if (!Array.isArray(cases) || !Array.isArray(disputes)) throw new TypeError('Review cases and disputes must be arrays')
  const minimum = Number(options.minimum ?? 24)
  const seed = Number(options.seed ?? 20260713)
  if (!Number.isInteger(minimum) || minimum <= 0) throw new Error('Review minimum must be a positive integer')
  if (cases.length < minimum) throw new Error(`Review selection requires at least ${minimum} cases`)
  const caseById = new Map()
  for (const item of cases) {
    const caseId = String(item?.caseId || '')
    if (!caseId || caseById.has(caseId)) throw new Error(`Invalid or duplicate review case: ${caseId}`)
    caseById.set(caseId, item)
  }
  const disputeById = new Map()
  for (const dispute of disputes) {
    const caseId = String(dispute?.caseId || '')
    if (!caseById.has(caseId)) throw new Error(`Dispute references unknown case: ${caseId}`)
    disputeById.set(caseId, dispute)
  }
  const selected = [...disputeById.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([caseId, dispute]) => ({
      caseId,
      selectionReason: 'dispute',
      disputeReasons: dispute.reasons || []
    }))
  const needed = Math.max(0, minimum - selected.length)
  const samples = [...caseById.keys()]
    .filter((caseId) => !disputeById.has(caseId))
    .sort((left, right) => validationStableHash(`${seed}:review:${left}`).localeCompare(validationStableHash(`${seed}:review:${right}`)))
    .slice(0, needed)
    .map((caseId) => ({ caseId, selectionReason: 'deterministic-sample', disputeReasons: [] }))
  return [...selected, ...samples]
}
