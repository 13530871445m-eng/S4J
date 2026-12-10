import { randomUUID as nodeRandomUUID } from 'node:crypto'

import { importAnnotationRound } from './annotationRepository.js'
import { pickRawFields } from './blindPacket.js'
import { findDisputes, selectReviewCases } from './disputes.js'

function parseJson(value, fallback) {
  try { return JSON.parse(value) } catch { return fallback }
}

function validationError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function mapReviewDecision(row) {
  if (!row) return null
  const detail = parseJson(row.decision_json, {})
  return {
    id: row.id,
    projectId: row.project_id,
    caseId: row.case_id,
    reviewerId: row.reviewer_id,
    decision: row.decision,
    rationale: row.rationale,
    mergedAnnotation: detail.mergedAnnotation || null,
    createdAt: row.created_at
  }
}

function readRoundCase(db, projectId, round, caseId) {
  const metadata = db.prepare(`
    SELECT information_sufficient, insufficiency_reason
    FROM annotation_case_metadata
    WHERE project_id = ? AND round_key = ? AND case_id = ?
  `).get(projectId, round, caseId)
  if (!metadata) return null
  const judgments = db.prepare(`
    SELECT candidate_id, relevance_grade, reason, evidence_json, certainty, uncertainty_reason
    FROM retrieval_judgments
    WHERE project_id = ? AND round_key = ? AND case_id = ?
    ORDER BY candidate_id
  `).all(projectId, round, caseId).map((row) => ({
    candidateId: row.candidate_id,
    grade: row.relevance_grade,
    reason: row.reason,
    evidence: parseJson(row.evidence_json, []),
    lowCertainty: row.certainty === 'low',
    uncertaintyReason: row.uncertainty_reason || ''
  }))
  const nodeRows = db.prepare(`
    SELECT id, node_key, node_type, level_id, label, reason, evidence_json, uncertainty_reason
    FROM trace_nodes
    WHERE project_id = ? AND round_key = ? AND case_id = ?
    ORDER BY rowid
  `).all(projectId, round, caseId)
  const nodeKeyByDatabaseId = new Map(nodeRows.map((row) => [row.id, row.node_key]))
  const nodes = nodeRows.map((row) => ({
    id: row.node_key,
    nodeType: row.node_type,
    levelId: Number(row.level_id),
    label: row.label,
    reason: row.reason,
    evidence: parseJson(row.evidence_json, []),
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
    sourceNodeId: nodeKeyByDatabaseId.get(row.source_node_id),
    targetNodeId: nodeKeyByDatabaseId.get(row.target_node_id),
    relationType: row.relation_type,
    reason: row.reason,
    evidence: parseJson(row.evidence_json, []),
    requiresReview: Boolean(row.requires_review)
  }))
  return {
    projectId,
    caseId,
    round,
    informationSufficient: Boolean(metadata.information_sufficient),
    insufficiencyReason: metadata.insufficiency_reason || '',
    retrievalJudgments: judgments,
    trace: { nodes, edges }
  }
}

export function createValidationService(db, options = {}) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A SQLite database is required')
  const seed = Number(options.seed ?? 20260713)
  const minimumReview = Number(options.minimumReview ?? 24)
  const randomUUID = options.randomUUID || nodeRandomUUID
  const now = options.now || (() => new Date().toISOString())

  function listProjects() {
    return db.prepare(`
      SELECT p.*,
        (SELECT COUNT(*) FROM validation_cases c WHERE c.project_id = p.id) case_count,
        (SELECT COUNT(*) FROM annotation_rounds r WHERE r.project_id = p.id AND r.status = 'complete') completed_round_count,
        (SELECT COUNT(*) FROM review_decisions d WHERE d.project_id = p.id) review_count
      FROM validation_projects p ORDER BY p.created_at DESC, p.id
    `).all().map((row) => ({
      id: row.id,
      version: row.version,
      status: row.status,
      datasetSignature: row.dataset_signature,
      seed: row.seed,
      handbookHash: row.handbook_hash || '',
      algorithmVersion: row.algorithm_version,
      featureSchemaVersion: row.feature_schema_version,
      caseCount: row.case_count,
      completedRoundCount: row.completed_round_count,
      reviewCount: row.review_count,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }))
  }

  function projectCaseRows(projectId) {
    return db.prepare(`
      SELECT case_id, difficulty, partition_name, raw_json, candidate_pool_json, selection_order
      FROM validation_cases WHERE project_id = ? ORDER BY selection_order
    `).all(projectId)
  }

  function listReviewCases(projectId) {
    const cases = projectCaseRows(projectId)
    if (cases.length === 0) return []
    const completedRounds = db.prepare(`
      SELECT COUNT(*) count FROM annotation_rounds
      WHERE project_id = ? AND status = 'complete' AND round_key IN ('a', 'b')
    `).get(projectId).count
    if (completedRounds !== 2) return []
    const roundA = cases.map((row) => readRoundCase(db, projectId, 'a', row.case_id)).filter(Boolean)
    const roundB = cases.map((row) => readRoundCase(db, projectId, 'b', row.case_id)).filter(Boolean)
    if (roundA.length !== cases.length || roundB.length !== cases.length) return []
    const disputes = findDisputes(roundA, roundB)
    const selected = selectReviewCases(cases.map((row) => ({ caseId: row.case_id })), disputes, {
      minimum: minimumReview,
      seed
    })
    const reviewed = new Set(db.prepare('SELECT case_id FROM review_decisions WHERE project_id = ?').all(projectId).map((row) => row.case_id))
    const rowById = new Map(cases.map((row) => [row.case_id, row]))
    return selected.map((item, index) => {
      const row = rowById.get(item.caseId)
      const raw = parseJson(row.raw_json, {})
      return {
        ...item,
        reviewOrder: index + 1,
        difficulty: row.difficulty,
        partition: row.partition_name,
        accidentName: raw.事故名称 || item.caseId,
        accidentType: raw.事故类型 || '未分类',
        reviewed: reviewed.has(item.caseId)
      }
    })
  }

  function hasReviewDecision(projectId, caseId) {
    return Boolean(db.prepare(`
      SELECT id FROM review_decisions WHERE project_id = ? AND case_id = ?
    `).get(projectId, caseId))
  }

  function getReviewPacket(projectId, caseId, { includeAlgorithm = false } = {}) {
    const row = db.prepare(`
      SELECT raw_json, candidate_pool_json FROM validation_cases
      WHERE project_id = ? AND case_id = ?
    `).get(projectId, caseId)
    if (!row) return null
    const roundA = readRoundCase(db, projectId, 'a', caseId)
    const roundB = readRoundCase(db, projectId, 'b', caseId)
    if (!roundA || !roundB) return null
    const candidatePool = parseJson(row.candidate_pool_json, {})
    const candidates = candidatePool?.artifact?.candidates || []
    const reviewDecision = mapReviewDecision(db.prepare(`
      SELECT * FROM review_decisions WHERE project_id = ? AND case_id = ?
    `).get(projectId, caseId))
    const disputes = findDisputes([roundA], [roundB])
    const packet = {
      projectId,
      caseId,
      rawCase: pickRawFields(parseJson(row.raw_json, {})),
      candidateRecords: candidates.map((candidate) => ({
        candidateId: String(candidate.candidateId),
        fields: pickRawFields(candidate.accident || {})
      })),
      roundA,
      roundB,
      differences: disputes[0]?.reasons || [],
      reviewDecision
    }
    if (includeAlgorithm && reviewDecision) {
      packet.algorithmComparison = {
        rankedCandidates: candidates.map((candidate) => ({
          candidateId: String(candidate.candidateId),
          sources: candidate.sources || [],
          controlKinds: candidate.controlKinds || [],
          controlMatches: candidate.controlMatches || []
        }))
      }
    }
    return packet
  }

  function saveReviewDecision(projectId, caseId, decision) {
    if (hasReviewDecision(projectId, caseId)) throw validationError('REVIEW_IMMUTABLE', '复核决定已保存且不可变。')
    const selected = listReviewCases(projectId)
    if (!selected.some((item) => item.caseId === caseId)) throw validationError('REVIEW_CASE_NOT_SELECTED', '案例不在当前复核集合中。')
    const id = randomUUID()
    const createdAt = now()
    db.prepare(`
      INSERT INTO review_decisions (
        id, project_id, case_id, reviewer_id, decision, rationale, decision_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      projectId,
      caseId,
      decision.reviewerId,
      decision.decision,
      decision.rationale,
      JSON.stringify({ mergedAnnotation: decision.mergedAnnotation || null }),
      createdAt
    )
    return mapReviewDecision(db.prepare('SELECT * FROM review_decisions WHERE id = ?').get(id))
  }

  function getReleasedReport(reportId) {
    const row = db.prepare(`
      SELECT r.*, v.status validation_status, v.exit_code, v.metrics_json, v.failures_json
      FROM validation_reports r JOIN validation_runs v ON v.id = r.run_id
      WHERE r.id = ? AND r.status = 'released' AND r.released_at IS NOT NULL
    `).get(reportId)
    if (!row) return null
    return {
      id: row.id,
      projectId: row.project_id,
      runId: row.run_id,
      status: row.status,
      reportType: row.report_type,
      validationStatus: row.validation_status,
      fileHash: row.file_hash,
      exitCode: row.exit_code,
      metrics: parseJson(row.metrics_json, {}),
      failures: parseJson(row.failures_json, []),
      releasedAt: row.released_at
    }
  }

  return {
    listProjects,
    listReviewCases,
    getReviewPacket,
    hasReviewDecision,
    saveReviewDecision,
    getReleasedReport,
    createProject: options.createProject || (() => { throw validationError('VALIDATION_NOT_READY', '请使用项目创建脚本准备新的验证项目。') }),
    importAnnotations: (projectId, body, context) => importAnnotationRound(db, projectId, body?.round, body?.jsonl, { annotatorId: context?.userId }),
    freezeProject: options.freezeProject || (() => { throw validationError('VALIDATION_NOT_READY', '验证数据尚未满足冻结条件。') }),
    runProject: options.runProject || (() => { throw validationError('VALIDATION_NOT_READY', '验证数据尚未冻结，不能运行。') }),
    releaseReport: options.releaseReport || (() => { throw validationError('VALIDATION_NOT_READY', '验证报告尚未满足发布条件。') })
  }
}

export { mapReviewDecision, readRoundCase, validationError }
