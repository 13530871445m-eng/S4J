const FORBIDDEN_KEY = /similarity|score|rank|model|algorithmOutput|candidateSource|roundA|roundB/i
const NODE_TYPES = new Set([
  'condition',
  'direct_cause',
  'management_cause',
  'organization_cause',
  'external_cause',
  'event',
  'consequence'
])
const RELATION_TYPES = new Set(['causes', 'enables', 'aggravates', 'precedes', 'leads_to'])

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} must be an object`)
}

function assertAllowedKeys(value, allowed, label) {
  assertObject(value, label)
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEY.test(key)) throw new Error(`${label}.${key} is forbidden`)
    if (!allowed.has(key)) throw new Error(`${label}.${key} is unknown`)
  }
}

function assertText(value, label) {
  if (!String(value ?? '').trim()) throw new Error(`${label} is required`)
}

function validateEvidenceItem(item, context, label) {
  const allowed = new Set(['record', 'sourceField', 'quote', 'start', 'end', 'exactValue'])
  assertAllowedKeys(item, allowed, label)
  if (!['query', 'candidate'].includes(item.record)) throw new Error(`${label}.record is invalid`)
  assertText(item.sourceField, `${label}.sourceField`)
  assertText(item.quote, `${label}.quote`)
  const source = item.record === 'query' ? context.queryFields : context.candidateFields
  if (!source || !Object.prototype.hasOwnProperty.call(source, item.sourceField)) {
    throw new Error(`${label}.sourceField is not present in the source record`)
  }
  const sourceValue = String(source[item.sourceField] ?? '')
  const quote = String(item.quote)
  const hasOffsets = Number.isInteger(item.start) && Number.isInteger(item.end)
  const offsetsMatch = hasOffsets && item.start >= 0 && item.end >= item.start && sourceValue.slice(item.start, item.end) === quote
  const exactFieldMatch = item.exactValue != null
    && String(item.exactValue) === sourceValue
    && quote === sourceValue
  if (!offsetsMatch && !exactFieldMatch) throw new Error(`${label}.quote must match offsets or the exact source-field value`)
  return { ...item }
}

function validateEvidenceList(value, context, label) {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${label} must contain evidence`)
  return value.map((item, index) => validateEvidenceItem(item, context, `${label}[${index}]`))
}

function validateCertainty(value, label) {
  const lowCertainty = Boolean(value.lowCertainty)
  const uncertaintyReason = String(value.uncertaintyReason || '')
  if (lowCertainty && !uncertaintyReason.trim()) throw new Error(`${label}.uncertaintyReason is required for low-certainty annotations`)
  return { lowCertainty, uncertaintyReason }
}

export function validateRetrievalJudgment(judgment, context = {}) {
  const allowed = new Set(['candidateId', 'grade', 'reason', 'evidence', 'lowCertainty', 'uncertaintyReason'])
  assertAllowedKeys(judgment, allowed, 'retrievalJudgment')
  assertText(judgment.candidateId, 'retrievalJudgment.candidateId')
  if (!Number.isInteger(judgment.grade) || judgment.grade < 0 || judgment.grade > 3) {
    throw new Error('retrievalJudgment.grade must be an integer from 0 to 3')
  }
  assertText(judgment.reason, 'retrievalJudgment.reason')
  const certainty = validateCertainty(judgment, 'retrievalJudgment')
  return {
    candidateId: String(judgment.candidateId),
    grade: judgment.grade,
    reason: String(judgment.reason),
    evidence: validateEvidenceList(judgment.evidence, context, 'retrievalJudgment.evidence'),
    ...certainty
  }
}

function validateTraceNode(node, context, index) {
  const label = `trace.nodes[${index}]`
  const allowed = new Set(['id', 'nodeType', 'levelId', 'label', 'reason', 'evidence', 'lowCertainty', 'uncertaintyReason'])
  assertAllowedKeys(node, allowed, label)
  assertText(node.id, `${label}.id`)
  if (!NODE_TYPES.has(node.nodeType)) throw new Error(`${label}.nodeType is invalid`)
  if (!Number.isInteger(node.levelId) || node.levelId < 1 || node.levelId > 6) throw new Error(`${label}.levelId is invalid`)
  assertText(node.label, `${label}.label`)
  assertText(node.reason, `${label}.reason`)
  const certainty = validateCertainty(node, label)
  return {
    id: String(node.id),
    nodeType: node.nodeType,
    levelId: node.levelId,
    label: String(node.label),
    reason: String(node.reason),
    evidence: validateEvidenceList(node.evidence, { queryFields: context.queryFields }, `${label}.evidence`),
    ...certainty
  }
}

function validateTraceEdge(edge, context, nodeIds, index) {
  const label = `trace.edges[${index}]`
  const allowed = new Set(['id', 'sourceNodeId', 'targetNodeId', 'relationType', 'reason', 'evidence', 'requiresReview'])
  assertAllowedKeys(edge, allowed, label)
  for (const key of ['id', 'sourceNodeId', 'targetNodeId', 'reason']) assertText(edge[key], `${label}.${key}`)
  if (!nodeIds.has(String(edge.sourceNodeId))) throw new Error(`${label}.sourceNodeId does not reference a node`)
  if (!nodeIds.has(String(edge.targetNodeId))) throw new Error(`${label}.targetNodeId does not reference a node`)
  if (String(edge.sourceNodeId) === String(edge.targetNodeId)) throw new Error(`${label} cannot be self-referencing`)
  if (!RELATION_TYPES.has(edge.relationType)) throw new Error(`${label}.relationType is invalid`)
  return {
    id: String(edge.id),
    sourceNodeId: String(edge.sourceNodeId),
    targetNodeId: String(edge.targetNodeId),
    relationType: edge.relationType,
    reason: String(edge.reason),
    evidence: validateEvidenceList(edge.evidence, { queryFields: context.queryFields }, `${label}.evidence`),
    requiresReview: Boolean(edge.requiresReview)
  }
}

export function validateTraceGraph(graph, context = {}) {
  assertAllowedKeys(graph, new Set(['nodes', 'edges']), 'trace')
  if (!Array.isArray(graph.nodes)) throw new Error('trace.nodes must be an array')
  if (!Array.isArray(graph.edges)) throw new Error('trace.edges must be an array')
  const nodes = graph.nodes.map((node, index) => validateTraceNode(node, context, index))
  const nodeIds = new Set(nodes.map((node) => node.id))
  if (nodeIds.size !== nodes.length) throw new Error('trace.nodes contains duplicate ids')
  const edges = graph.edges.map((edge, index) => validateTraceEdge(edge, context, nodeIds, index))
  return { nodes, edges }
}

export function validateAnnotationRound(round, context = {}) {
  const allowed = new Set([
    'projectId', 'caseId', 'round', 'informationSufficient', 'insufficiencyReason',
    'retrievalJudgments', 'trace'
  ])
  assertAllowedKeys(round, allowed, 'annotationRound')
  assertText(round.projectId, 'annotationRound.projectId')
  assertText(round.caseId, 'annotationRound.caseId')
  if (!['a', 'b'].includes(round.round)) throw new Error('annotationRound.round must be a or b')
  if (typeof round.informationSufficient !== 'boolean') throw new Error('annotationRound.informationSufficient must be boolean')
  const insufficiencyReason = String(round.insufficiencyReason || '')
  if (!round.informationSufficient && !insufficiencyReason.trim()) {
    throw new Error('annotationRound.insufficiencyReason is required when information is insufficient')
  }
  if (!Array.isArray(round.retrievalJudgments)) throw new Error('annotationRound.retrievalJudgments must be an array')
  const judgments = round.retrievalJudgments.map((judgment) => {
    const candidateFields = context.candidatesById?.[judgment.candidateId]
    if (!candidateFields) throw new Error(`Unknown candidateId: ${judgment.candidateId}`)
    return validateRetrievalJudgment(judgment, { queryFields: context.queryFields, candidateFields })
  })
  return {
    projectId: String(round.projectId),
    caseId: String(round.caseId),
    round: round.round,
    informationSufficient: round.informationSufficient,
    insufficiencyReason,
    retrievalJudgments: judgments,
    trace: validateTraceGraph(round.trace, { queryFields: context.queryFields })
  }
}

export { FORBIDDEN_KEY, NODE_TYPES, RELATION_TYPES }
