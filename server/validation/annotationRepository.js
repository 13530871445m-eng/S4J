import { createHash } from 'node:crypto'

import { validateAnnotationRound } from './annotationSchema.js'
import { buildBlindPacketBundle } from './blindPacket.js'

function sha256(value) {
  return createHash('sha256').update(String(value), 'utf8').digest('hex')
}

function parseJsonl(jsonl) {
  if (typeof jsonl !== 'string' || !jsonl.trim()) throw new Error('Annotation JSONL is empty')
  return jsonl.trim().split(/\r?\n/).map((line, index) => {
    try {
      return JSON.parse(line)
    } catch (error) {
      throw new Error(`Annotation JSONL line ${index + 1} is invalid: ${error.message}`)
    }
  })
}

function databaseNodeId(projectId, round, caseId, nodeId) {
  return `${projectId}:${round}:${caseId}:${nodeId}`
}

export function importAnnotationRound(db, projectId, round, jsonl, options = {}) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A SQLite database is required')
  if (!['a', 'b'].includes(round)) throw new Error('Annotation round must be a or b')
  const fileHash = sha256(jsonl)
  const existing = db.prepare(`
    SELECT id, file_hash FROM annotation_rounds WHERE project_id = ? AND round_key = ?
  `).get(projectId, round)
  if (existing) {
    if (existing.file_hash === fileHash) {
      return { imported: false, idempotent: true, roundId: existing.id, fileHash }
    }
    throw new Error(`Completed annotation round ${round} is immutable; create a new project version`)
  }

  const project = db.prepare('SELECT id, handbook_hash FROM validation_projects WHERE id = ?').get(projectId)
  if (!project) throw new Error(`Unknown validation project: ${projectId}`)
  if (!String(project.handbook_hash || '').trim()) throw new Error('A frozen handbook hash is required before annotation import')
  const caseRows = db.prepare(`
    SELECT case_id, raw_json, candidate_pool_json FROM validation_cases
    WHERE project_id = ? ORDER BY selection_order
  `).all(projectId)
  const caseById = new Map(caseRows.map((row) => [String(row.case_id), row]))
  const parsed = parseJsonl(jsonl)
  if (parsed.length !== caseRows.length) {
    throw new Error(`Annotation round must contain every project case: expected ${caseRows.length}, received ${parsed.length}`)
  }
  const seenCases = new Set()
  const validatedCases = []
  for (const annotation of parsed) {
    if (String(annotation.projectId) !== String(projectId)) throw new Error(`Annotation project mismatch for case ${annotation.caseId || ''}`)
    if (annotation.round !== round) throw new Error(`Annotation round mismatch for case ${annotation.caseId || ''}`)
    const caseId = String(annotation.caseId || '')
    if (!caseById.has(caseId)) throw new Error(`Unknown validation case: ${caseId}`)
    if (seenCases.has(caseId)) throw new Error(`Duplicate annotation case: ${caseId}`)
    seenCases.add(caseId)
    const caseRow = caseById.get(caseId)
    const accident = JSON.parse(caseRow.raw_json)
    const candidatePool = JSON.parse(caseRow.candidate_pool_json || '[]')
    const candidates = candidatePool?.artifact?.candidates
    if (!Array.isArray(candidates) || candidates.length === 0) throw new Error(`Case ${caseId} has no prepared candidate pool`)
    const bundle = buildBlindPacketBundle({ projectId, caseId, accident }, candidates, { round })
    const candidatesById = Object.fromEntries(bundle.packet.candidates.map((candidate) => [candidate.candidateId, candidate.fields]))
    const judgmentIds = annotation.retrievalJudgments?.map((judgment) => String(judgment.candidateId)) || []
    if (new Set(judgmentIds).size !== judgmentIds.length) throw new Error(`Case ${caseId} contains duplicate candidate judgments`)
    const expectedIds = Object.keys(bundle.candidateMap).sort()
    if (judgmentIds.length !== expectedIds.length || judgmentIds.slice().sort().some((id, index) => id !== expectedIds[index])) {
      throw new Error(`Case ${caseId} candidate judgments are incomplete or contain unknown candidates`)
    }
    const validated = validateAnnotationRound(annotation, {
      queryFields: bundle.packet.query.fields,
      candidatesById
    })
    validatedCases.push({
      ...validated,
      retrievalJudgments: validated.retrievalJudgments.map((judgment) => ({
        ...judgment,
        candidateId: bundle.candidateMap[judgment.candidateId]
      }))
    })
  }

  const now = options.now?.() || new Date().toISOString()
  const roundId = `${projectId}:${round}:${fileHash.slice(0, 16)}`
  let judgmentCount = 0
  let nodeCount = 0
  let edgeCount = 0
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare(`
      INSERT INTO annotation_rounds (
        id, project_id, round_key, status, file_hash, handbook_hash,
        annotator_id, annotation_source, imported_at, created_at
      ) VALUES (?, ?, ?, 'complete', ?, ?, ?, 'ai', ?, ?)
    `).run(roundId, projectId, round, fileHash, project.handbook_hash, options.annotatorId || null, now, now)
    const insertJudgment = db.prepare(`
      INSERT INTO retrieval_judgments (
        project_id, round_key, case_id, candidate_id, relevance_grade,
        reason, evidence_json, certainty, uncertainty_reason, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const insertCaseMetadata = db.prepare(`
      INSERT INTO annotation_case_metadata (
        project_id, round_key, case_id, information_sufficient,
        insufficiency_reason, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `)
    const insertNode = db.prepare(`
      INSERT INTO trace_nodes (
        id, project_id, round_key, case_id, node_key, node_type, level_id,
        label, reason, evidence_json, uncertainty_reason, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const insertEdge = db.prepare(`
      INSERT INTO trace_edges (
        id, project_id, round_key, case_id, source_node_id, target_node_id,
        relation_type, reason, evidence_json, requires_review, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    for (const annotation of validatedCases) {
      insertCaseMetadata.run(
        projectId,
        round,
        annotation.caseId,
        annotation.informationSufficient ? 1 : 0,
        annotation.insufficiencyReason,
        now
      )
      for (const judgment of annotation.retrievalJudgments) {
        insertJudgment.run(
          projectId,
          round,
          annotation.caseId,
          judgment.candidateId,
          judgment.grade,
          judgment.reason,
          JSON.stringify(judgment.evidence),
          judgment.lowCertainty ? 'low' : 'normal',
          judgment.uncertaintyReason,
          now
        )
        judgmentCount += 1
      }
      const nodeIds = new Map()
      for (const node of annotation.trace.nodes) {
        const id = databaseNodeId(projectId, round, annotation.caseId, node.id)
        nodeIds.set(node.id, id)
        insertNode.run(
          id,
          projectId,
          round,
          annotation.caseId,
          node.id,
          node.nodeType,
          node.levelId,
          node.label,
          node.reason,
          JSON.stringify(node.evidence),
          node.uncertaintyReason,
          now
        )
        nodeCount += 1
      }
      for (const edge of annotation.trace.edges) {
        insertEdge.run(
          databaseNodeId(projectId, round, annotation.caseId, edge.id),
          projectId,
          round,
          annotation.caseId,
          nodeIds.get(edge.sourceNodeId),
          nodeIds.get(edge.targetNodeId),
          edge.relationType,
          edge.reason,
          JSON.stringify(edge.evidence),
          edge.requiresReview ? 1 : 0,
          now
        )
        edgeCount += 1
      }
    }
    const otherRound = db.prepare(`
      SELECT id FROM annotation_rounds WHERE project_id = ? AND round_key <> ? AND status = 'complete'
    `).get(projectId, round)
    db.prepare('UPDATE validation_cases SET status = ? WHERE project_id = ?')
      .run(otherRound ? 'annotations-complete' : `round-${round}-complete`, projectId)
    db.prepare('UPDATE validation_projects SET status = ?, updated_at = ? WHERE id = ?')
      .run(otherRound ? 'annotations-complete' : `round-${round}-complete`, now, projectId)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  return {
    imported: true,
    idempotent: false,
    roundId,
    fileHash,
    caseCount: validatedCases.length,
    judgmentCount,
    nodeCount,
    edgeCount
  }
}
