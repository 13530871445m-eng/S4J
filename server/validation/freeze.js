import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'

import { createValidationService } from './service.js'

function gateError(message) {
  const error = new Error(message)
  error.code = 'VALIDATION_NOT_READY'
  return error
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stableValue(value[key])]))
}

export function canonicalJson(value) {
  return JSON.stringify(stableValue(value))
}

export function sha256Text(value) {
  return createHash('sha256').update(String(value), 'utf8').digest('hex')
}

function parseJson(value, label, fallback = null) {
  try {
    return JSON.parse(value)
  } catch (error) {
    if (fallback !== null) return fallback
    throw gateError(`${label} contains invalid JSON: ${error.message}`)
  }
}

function nonEmptyEvidence(value) {
  return Array.isArray(value) && value.some((item) => {
    if (!item || typeof item !== 'object') return false
    const field = String(item.field || item.sourceField || '').trim()
    const quote = String(item.quote || item.text || item.value || '').trim()
    return Boolean(field && quote)
  })
}

function readRoundCase(db, projectId, round, caseId) {
  const metadata = db.prepare(`
    SELECT information_sufficient, insufficiency_reason
    FROM annotation_case_metadata
    WHERE project_id = ? AND round_key = ? AND case_id = ?
  `).get(projectId, round, caseId)
  if (!metadata) throw gateError(`Case ${caseId} is missing round ${round.toUpperCase()} metadata.`)

  const judgments = db.prepare(`
    SELECT candidate_id, relevance_grade, reason, evidence_json, certainty, uncertainty_reason
    FROM retrieval_judgments
    WHERE project_id = ? AND round_key = ? AND case_id = ?
    ORDER BY candidate_id
  `).all(projectId, round, caseId).map((row) => ({
    candidateId: row.candidate_id,
    grade: Number(row.relevance_grade),
    reason: row.reason,
    evidence: parseJson(row.evidence_json, `Retrieval evidence for ${caseId}/${round}`, []),
    lowCertainty: row.certainty === 'low',
    uncertaintyReason: row.uncertainty_reason || ''
  }))

  const nodeRows = db.prepare(`
    SELECT id, node_key, node_type, level_id, label, reason, evidence_json, uncertainty_reason
    FROM trace_nodes
    WHERE project_id = ? AND round_key = ? AND case_id = ?
    ORDER BY rowid
  `).all(projectId, round, caseId)
  const nodeKeyById = new Map(nodeRows.map((row) => [row.id, row.node_key]))
  const nodes = nodeRows.map((row) => ({
    id: row.node_key,
    nodeType: row.node_type,
    levelId: Number(row.level_id),
    label: row.label,
    reason: row.reason,
    evidence: parseJson(row.evidence_json, `Trace node evidence for ${caseId}/${round}`, []),
    lowCertainty: Boolean(row.uncertainty_reason),
    uncertaintyReason: row.uncertainty_reason || ''
  }))
  const edges = db.prepare(`
    SELECT id, source_node_id, target_node_id, relation_type, reason, evidence_json, requires_review
    FROM trace_edges
    WHERE project_id = ? AND round_key = ? AND case_id = ?
    ORDER BY rowid
  `).all(projectId, round, caseId).map((row) => ({
    id: String(row.id).split(':').at(-1),
    sourceNodeId: nodeKeyById.get(row.source_node_id),
    targetNodeId: nodeKeyById.get(row.target_node_id),
    relationType: row.relation_type,
    reason: row.reason,
    evidence: parseJson(row.evidence_json, `Trace edge evidence for ${caseId}/${round}`, []),
    requiresReview: Boolean(row.requires_review)
  }))

  return {
    informationSufficient: Boolean(metadata.information_sufficient),
    insufficiencyReason: metadata.insufficiency_reason || '',
    retrievalJudgments: judgments,
    trace: { nodes, edges }
  }
}

function validateAnnotationEvidence(caseId, annotation) {
  if (!annotation.informationSufficient && !String(annotation.insufficiencyReason || '').trim()) {
    throw gateError(`Case ${caseId} is marked information-insufficient without a reason.`)
  }
  for (const judgment of annotation.retrievalJudgments || []) {
    if (!String(judgment.reason || '').trim()) throw gateError(`Case ${caseId} has a retrieval judgment without a reason.`)
    if (Number(judgment.grade) >= 1 && !nonEmptyEvidence(judgment.evidence)) {
      throw gateError(`Case ${caseId} has missing required evidence on a relevant retrieval judgment.`)
    }
    if (judgment.lowCertainty && !String(judgment.uncertaintyReason || '').trim()) {
      throw gateError(`Case ${caseId} has a low-certainty judgment without an uncertainty reason.`)
    }
  }
  for (const node of annotation.trace?.nodes || []) {
    if (!String(node.reason || '').trim() || !nonEmptyEvidence(node.evidence)) {
      throw gateError(`Case ${caseId} has missing required evidence on a trace node.`)
    }
  }
  for (const edge of annotation.trace?.edges || []) {
    if (!String(edge.reason || '').trim() || !nonEmptyEvidence(edge.evidence)) {
      throw gateError(`Case ${caseId} has missing required evidence on a trace edge.`)
    }
  }
}

function validateProjectInputs(db, projectId, options) {
  const project = db.prepare('SELECT * FROM validation_projects WHERE id = ?').get(projectId)
  if (!project) throw gateError(`Unknown validation project: ${projectId}`)
  const cases = db.prepare(`
    SELECT case_id, accident_id, duplicate_group, difficulty, partition_name,
      raw_json, candidate_pool_json, status, selection_order
    FROM validation_cases WHERE project_id = ? ORDER BY selection_order
  `).all(projectId)
  if (cases.length !== 120) throw gateError(`Validation freeze requires exactly 120 completed cases; received ${cases.length}.`)
  if (cases.some((item) => !['calibration', 'test'].includes(item.partition_name))) {
    throw gateError('Every validation case must have a calibration or test partition.')
  }
  const calibrationCount = cases.filter((item) => item.partition_name === 'calibration').length
  const testCount = cases.filter((item) => item.partition_name === 'test').length
  if (calibrationCount !== 40 || testCount !== 80) {
    throw gateError(`Validation partitions must contain 40 calibration and 80 test cases; received ${calibrationCount}/${testCount}.`)
  }
  const selectionManifest = parseJson(project.selection_manifest_json, 'Selection manifest')
  if (selectionManifest.datasetSignature !== project.dataset_signature) {
    throw gateError('Selection manifest dataset signature mismatch.')
  }
  for (const item of cases) {
    const pool = parseJson(item.candidate_pool_json, `Candidate pool for ${item.case_id}`)
    if (pool?.manifest?.datasetSignature !== project.dataset_signature) {
      throw gateError(`Candidate artifact dataset signature mismatch for case ${item.case_id}.`)
    }
  }

  const rounds = db.prepare(`
    SELECT round_key, status, file_hash, handbook_hash
    FROM annotation_rounds WHERE project_id = ? ORDER BY round_key
  `).all(projectId)
  const completeRounds = rounds.filter((item) => item.status === 'complete' && ['a', 'b'].includes(item.round_key))
  if (completeRounds.length !== 2 || new Set(completeRounds.map((item) => item.round_key)).size !== 2) {
    throw gateError('Validation freeze requires two complete annotation rounds (A and B).')
  }
  if (completeRounds.some((item) => item.handbook_hash !== project.handbook_hash)) {
    throw gateError('Annotation handbook hash mismatch.')
  }

  const reviewRows = db.prepare('SELECT * FROM review_decisions WHERE project_id = ? ORDER BY case_id').all(projectId)
  if (reviewRows.length < options.minimumReview) {
    throw gateError(`Validation freeze requires at least ${options.minimumReview} user-reviewed cases; received ${reviewRows.length}.`)
  }
  const requiredReviews = createValidationService(db, {
    minimumReview: options.minimumReview,
    seed: Number(project.seed)
  }).listReviewCases(projectId)
  const reviewedIds = new Set(reviewRows.map((row) => row.case_id))
  const unresolved = requiredReviews.filter((item) => !reviewedIds.has(item.caseId)).map((item) => item.caseId)
  if (unresolved.length > 0) {
    throw gateError(`Validation freeze has unresolved review cases: ${unresolved.slice(0, 10).join(', ')}.`)
  }
  return { project, cases, rounds: completeRounds, reviewRows, requiredReviews }
}

function resolveGoldAnnotation(db, projectId, caseId, decisionRow) {
  const roundA = readRoundCase(db, projectId, 'a', caseId)
  const roundB = readRoundCase(db, projectId, 'b', caseId)
  let sourceRound = 'a'
  let annotation = roundA
  if (decisionRow?.decision === 'accept-b') {
    sourceRound = 'b'
    annotation = roundB
  } else if (decisionRow?.decision === 'insufficient') {
    sourceRound = 'insufficient'
    annotation = {
      informationSufficient: false,
      insufficiencyReason: decisionRow.rationale,
      retrievalJudgments: [],
      trace: { nodes: [], edges: [] }
    }
  } else if (decisionRow?.decision === 'merge') {
    const detail = parseJson(decisionRow.decision_json, `Review decision for ${caseId}`, {})
    const merged = detail.mergedAnnotation
    if (!merged || !Array.isArray(merged.retrievalJudgments) || !Array.isArray(merged.trace?.nodes) || !Array.isArray(merged.trace?.edges)) {
      throw gateError(`Case ${caseId} has a merge decision without a complete merged annotation.`)
    }
    sourceRound = 'merged'
    annotation = merged
  } else if (decisionRow && decisionRow.decision !== 'accept-a') {
    throw gateError(`Case ${caseId} has an unsupported review decision: ${decisionRow.decision}.`)
  }
  validateAnnotationEvidence(caseId, annotation)
  return { sourceRound, annotation }
}

function jsonl(records) {
  return `${records.map(canonicalJson).join('\n')}\n`
}

function writeSnapshotDirectory(outputDirectory, files) {
  if (existsSync(outputDirectory)) throw gateError(`Validation snapshot already exists and is immutable: ${outputDirectory}`)
  const parent = path.dirname(outputDirectory)
  mkdirSync(parent, { recursive: true })
  const temporaryDirectory = `${outputDirectory}.tmp-${randomUUID()}`
  mkdirSync(temporaryDirectory)
  try {
    for (const [filename, content] of Object.entries(files)) {
      writeFileSync(path.join(temporaryDirectory, filename), content, { encoding: 'utf8', flag: 'wx' })
    }
    renameSync(temporaryDirectory, outputDirectory)
  } catch (error) {
    rmSync(temporaryDirectory, { recursive: true, force: true })
    throw error
  }
}

export function freezeValidationDataset(db, projectId, outputDirectory, options = {}) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A SQLite database is required')
  if (!String(outputDirectory || '').trim()) throw new TypeError('An output directory is required')
  const minimumReview = Number(options.minimumReview ?? 24)
  const { project, cases, rounds, reviewRows, requiredReviews } = validateProjectInputs(db, projectId, { minimumReview })
  const decisionByCase = new Map(reviewRows.map((row) => [row.case_id, row]))
  const caseRecords = []
  const retrievalRecords = []
  const traceRecords = []

  for (const item of cases) {
    const rawCase = parseJson(item.raw_json, `Raw case ${item.case_id}`)
    const candidatePool = parseJson(item.candidate_pool_json, `Candidate pool ${item.case_id}`)
    const { sourceRound, annotation } = resolveGoldAnnotation(db, projectId, item.case_id, decisionByCase.get(item.case_id))
    caseRecords.push({
      caseId: item.case_id,
      accidentId: item.accident_id,
      duplicateGroup: item.duplicate_group,
      difficulty: item.difficulty,
      partition: item.partition_name,
      selectionOrder: Number(item.selection_order),
      rawCase,
      candidatePoolManifest: candidatePool.manifest,
      candidateIds: (candidatePool.artifact?.candidates || []).map((candidate) => String(candidate.candidateId))
    })
    retrievalRecords.push({
      caseId: item.case_id,
      partition: item.partition_name,
      sourceRound,
      informationSufficient: annotation.informationSufficient,
      insufficiencyReason: annotation.insufficiencyReason || '',
      judgments: annotation.retrievalJudgments || []
    })
    traceRecords.push({
      caseId: item.case_id,
      partition: item.partition_name,
      sourceRound,
      informationSufficient: annotation.informationSufficient,
      insufficiencyReason: annotation.insufficiencyReason || '',
      nodes: annotation.trace?.nodes || [],
      edges: annotation.trace?.edges || []
    })
  }

  const reviewRecords = reviewRows.map((row) => ({
    id: row.id,
    caseId: row.case_id,
    reviewerId: row.reviewer_id,
    decision: row.decision,
    rationale: row.rationale,
    detail: parseJson(row.decision_json, `Review decision ${row.id}`, {}),
    createdAt: row.created_at
  }))
  const dataFiles = {
    'cases.jsonl': jsonl(caseRecords),
    'retrieval-judgments.jsonl': jsonl(retrievalRecords),
    'trace-annotations.jsonl': jsonl(traceRecords),
    'review-decisions.jsonl': jsonl(reviewRecords)
  }
  const fileMetadata = Object.fromEntries(Object.entries(dataFiles).map(([filename, content]) => [filename, {
    sha256: sha256Text(content),
    recordCount: content.trim() ? content.trim().split('\n').length : 0
  }]))
  const createdAt = project.frozen_at || options.now?.() || new Date().toISOString()
  const manifestBase = {
    schemaVersion: 1,
    projectId,
    projectVersion: Number(project.version),
    datasetSignature: project.dataset_signature,
    algorithmVersion: project.algorithm_version,
    featureSchemaVersion: project.feature_schema_version,
    handbookHash: project.handbook_hash,
    seed: Number(project.seed),
    caseCount: caseRecords.length,
    partitionCounts: {
      calibration: caseRecords.filter((item) => item.partition === 'calibration').length,
      test: caseRecords.filter((item) => item.partition === 'test').length
    },
    reviewCount: reviewRecords.length,
    requiredReviewCount: requiredReviews.length,
    annotationRoundHashes: Object.fromEntries(rounds.map((item) => [item.round_key, item.file_hash])),
    thresholds: parseJson(project.thresholds_json, 'Frozen validation thresholds', {}),
    files: fileMetadata,
    createdAt
  }
  const snapshotHash = sha256Text(canonicalJson(manifestBase))
  const manifest = { ...manifestBase, snapshotHash }
  writeSnapshotDirectory(outputDirectory, {
    ...dataFiles,
    'manifest.json': `${canonicalJson(manifest)}\n`
  })

  db.prepare(`
    UPDATE validation_projects SET status = 'frozen', frozen_at = ?, updated_at = ? WHERE id = ?
  `).run(createdAt, createdAt, projectId)
  return {
    projectId,
    outputDirectory,
    snapshotHash,
    caseCount: caseRecords.length,
    reviewCount: reviewRecords.length,
    manifest
  }
}

export function loadValidationSnapshot(snapshotDirectory) {
  const manifest = parseJson(readFileSync(path.join(snapshotDirectory, 'manifest.json'), 'utf8'), 'Snapshot manifest')
  const files = {}
  for (const [filename, metadata] of Object.entries(manifest.files || {})) {
    const content = readFileSync(path.join(snapshotDirectory, filename), 'utf8')
    if (sha256Text(content) !== metadata.sha256) throw gateError(`Snapshot hash mismatch for ${filename}.`)
    files[filename] = content.trim() ? content.trim().split(/\r?\n/).map((line) => JSON.parse(line)) : []
  }
  const { snapshotHash, ...manifestBase } = manifest
  if (sha256Text(canonicalJson(manifestBase)) !== snapshotHash) throw gateError('Snapshot manifest hash mismatch.')
  return { manifest, files }
}
