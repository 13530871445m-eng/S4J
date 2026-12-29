import { createHash, randomUUID as systemRandomUUID } from 'node:crypto'
import { validateSpecialGasAnnotation } from './annotationSchema.js'

function parse(value, fallback = {}) { try { return JSON.parse(value) } catch { return fallback } }
function error(code, message) { const cause = new Error(message); cause.code = code; return cause }

function stripBlindFields(annotation) {
  if (!annotation || typeof annotation !== 'object') return null
  const clone = structuredClone(annotation)
  delete clone.reference
  delete clone.reference_json
  delete clone.algorithmOutput
  delete clone.result
  return clone
}

function findRoundCase(payload, caseId) {
  const rows = Array.isArray(payload) ? payload : []
  return stripBlindFields(rows.find((item) => String(item?.caseId || item?.case_id || '') === String(caseId)) || null)
}

function diffAnnotations(roundA, roundB) {
  if (!roundA && !roundB) return []
  const keys = [...new Set([...(roundA ? Object.keys(roundA) : []), ...(roundB ? Object.keys(roundB) : [])])]
    .filter((key) => !['caseId', 'case_id', 'materialId'].includes(key))
    .sort()
  const differences = []
  for (const field of keys) {
    const left = roundA ? roundA[field] : undefined
    const right = roundB ? roundB[field] : undefined
    if (JSON.stringify(left ?? null) !== JSON.stringify(right ?? null)) {
      differences.push({ field, roundA: left ?? null, roundB: right ?? null })
    }
  }
  return differences
}

export function createSpecialGasReviewService({ db, now = () => new Date().toISOString(), randomUUID = systemRandomUUID } = {}) {
  function getCase(projectId, caseId) { return db.prepare('SELECT * FROM special_gas_validation_cases WHERE project_id = ? AND case_id = ?').get(projectId, caseId) }
  function getReview(projectId, caseId) { return db.prepare('SELECT * FROM special_gas_review_decisions WHERE project_id = ? AND case_id = ?').get(projectId, caseId) }
  function getRoundPayload(projectId, roundKey) {
    const row = db.prepare('SELECT payload_json FROM special_gas_annotation_rounds WHERE project_id = ? AND round_key = ?').get(projectId, roundKey)
    return row ? parse(row.payload_json, []) : []
  }

  function getReviewPacket(projectId, caseId) {
    const row = getCase(projectId, caseId)
    if (!row) return null
    const review = getReview(projectId, caseId)
    const roundA = findRoundCase(getRoundPayload(projectId, 'round-a'), caseId)
    const roundB = findRoundCase(getRoundPayload(projectId, 'round-b'), caseId)
    return {
      caseId: row.case_id,
      materialId: row.material_id,
      scenario: parse(row.scenario_json),
      reviewStatus: review ? 'reviewed' : 'pending',
      roundA,
      roundB,
      differences: diffAnnotations(roundA, roundB),
      ...(review ? { userDecision: parse(review.decision_json) } : {})
    }
  }

  function listReviewCases(projectId) {
    return db.prepare('SELECT project_id, case_id, material_id, scenario_json FROM special_gas_validation_cases WHERE project_id = ? ORDER BY selection_order').all(projectId).map((row) => ({ projectId: row.project_id, caseId: row.case_id, materialId: row.material_id, scenario: parse(row.scenario_json) }))
  }

  async function saveReview(projectId, input, { reviewerId } = {}) {
    const caseId = String(input?.caseId || '')
    if (!getCase(projectId, caseId)) throw error('REVIEW_CASE_NOT_FOUND', '复核案例不存在。')
    if (getReview(projectId, caseId)) throw error('REVIEW_IMMUTABLE', '复核决定不可覆盖。')
    if (!reviewerId) throw error('REVIEW_REVIEWER_REQUIRED', '必须提供复核人员。')
    const decision = validateSpecialGasAnnotation(input?.decision || input)
    const id = randomUUID()
    const rationale = String(decision.rationale)
    db.prepare('INSERT INTO special_gas_review_decisions (id, project_id, case_id, reviewer_id, decision_json, rationale, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, projectId, caseId, reviewerId, JSON.stringify(decision), rationale, now())
    return { id, projectId, caseId, reviewerId, decision, rationale, createdAt: now() }
  }

  function freezeHash(projectId) { return createHash('sha256').update(String(projectId)).digest('hex') }
  return Object.freeze({ listReviewCases, getReviewPacket, saveReview, freezeHash })
}
