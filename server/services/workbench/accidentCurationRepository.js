import { randomUUID } from 'node:crypto'
import { MEASURE_STATUSES, MEASURE_TYPES } from './accidentCurationSchema.js'

function nowIso() {
  return new Date().toISOString()
}

function text(value) {
  return String(value ?? '').trim()
}

function parseJson(value, fallback) {
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

export function createAccidentCurationRepository(db) {
  function listMeasures(accidentId) {
    return db.prepare(`
      SELECT * FROM accident_measures
      WHERE accident_id = ?
      ORDER BY updated_at DESC, created_at DESC
    `).all(String(accidentId)).map(mapMeasure)
  }

  function getMeasure(id) {
    const row = db.prepare('SELECT * FROM accident_measures WHERE id = ?').get(String(id))
    return row ? mapMeasure(row) : null
  }

  function saveMeasure(accidentId, input = {}) {
    const measureType = text(input.measureType || input.measure_type)
    const content = text(input.content)
    const status = text(input.status) || '待办'
    if (!MEASURE_TYPES.includes(measureType)) {
      const error = new Error('整改措施类型无效。')
      error.code = 'INVALID_MEASURE'
      throw error
    }
    if (!content) {
      const error = new Error('整改措施内容不能为空。')
      error.code = 'INVALID_MEASURE'
      throw error
    }
    if (!MEASURE_STATUSES.includes(status)) {
      const error = new Error('整改措施状态无效。')
      error.code = 'INVALID_MEASURE'
      throw error
    }
    if (status === '已闭环' && !text(input.verifyMethod || input.verify_method)) {
      const error = new Error('闭环前需要填写验证方式。')
      error.code = 'INVALID_MEASURE'
      throw error
    }

    const id = text(input.id) || randomUUID()
    const existing = getMeasure(id)
    const timestamp = nowIso()
    const closedAt = status === '已闭环' ? (existing?.closedAt || timestamp) : null
    db.prepare(`
      INSERT INTO accident_measures (
        id, accident_id, measure_type, content, responsible, due_date,
        verify_method, status, created_at, updated_at, closed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        measure_type = excluded.measure_type,
        content = excluded.content,
        responsible = excluded.responsible,
        due_date = excluded.due_date,
        verify_method = excluded.verify_method,
        status = excluded.status,
        updated_at = excluded.updated_at,
        closed_at = excluded.closed_at
    `).run(
      id,
      String(accidentId),
      measureType,
      content,
      text(input.responsible),
      text(input.dueDate || input.due_date),
      text(input.verifyMethod || input.verify_method),
      status,
      existing?.createdAt || timestamp,
      timestamp,
      closedAt
    )
    return getMeasure(id)
  }

  function deleteMeasure(id) {
    return db.prepare('DELETE FROM accident_measures WHERE id = ?').run(String(id)).changes ?? 0
  }

  function listSessions(accidentId) {
    return db.prepare(`
      SELECT * FROM analysis_sessions
      WHERE accident_id = ?
      ORDER BY updated_at DESC, created_at DESC
    `).all(String(accidentId)).map(mapSession)
  }

  function saveSession(accidentId, input = {}) {
    const method = text(input.method) || 'AcciMap'
    const id = text(input.id) || randomUUID()
    const existing = db.prepare('SELECT * FROM analysis_sessions WHERE id = ?').get(id)
    const timestamp = nowIso()
    db.prepare(`
      INSERT INTO analysis_sessions (
        id, accident_id, method, hypothesis, evidence_json, conclusion,
        created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        method = excluded.method,
        hypothesis = excluded.hypothesis,
        evidence_json = excluded.evidence_json,
        conclusion = excluded.conclusion,
        updated_at = excluded.updated_at
    `).run(
      id,
      String(accidentId),
      method,
      text(input.hypothesis),
      JSON.stringify(input.evidence || parseJson(existing?.evidence_json, [])),
      text(input.conclusion),
      text(input.createdBy || existing?.created_by),
      existing?.created_at || timestamp,
      timestamp
    )
    return mapSession(db.prepare('SELECT * FROM analysis_sessions WHERE id = ?').get(id))
  }

  function getFiveWhy(accidentId) {
    const row = db.prepare('SELECT steps_json, updated_at FROM accident_five_why WHERE accident_id = ?')
      .get(String(accidentId))
    if (!row) return { accidentId: String(accidentId), steps: [], updatedAt: null }
    return {
      accidentId: String(accidentId),
      steps: parseJson(row.steps_json, []),
      updatedAt: row.updated_at
    }
  }

  function saveFiveWhy(accidentId, steps = []) {
    const normalized = (Array.isArray(steps) ? steps : [])
      .slice(0, 5)
      .map((step, index) => ({
        order: index + 1,
        question: text(step?.question) || `为什么 ${index + 1}`,
        answer: text(step?.answer)
      }))
    const timestamp = nowIso()
    db.prepare(`
      INSERT INTO accident_five_why (accident_id, steps_json, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(accident_id) DO UPDATE SET
        steps_json = excluded.steps_json,
        updated_at = excluded.updated_at
    `).run(String(accidentId), JSON.stringify(normalized), timestamp)
    return getFiveWhy(accidentId)
  }

  function deleteAccidentArtifacts(accidentId) {
    const id = String(accidentId)
    db.prepare('DELETE FROM accident_measures WHERE accident_id = ?').run(id)
    db.prepare('DELETE FROM analysis_sessions WHERE accident_id = ?').run(id)
    db.prepare('DELETE FROM accident_five_why WHERE accident_id = ?').run(id)
  }

  return {
    listMeasures,
    getMeasure,
    saveMeasure,
    deleteMeasure,
    listSessions,
    saveSession,
    getFiveWhy,
    saveFiveWhy,
    deleteAccidentArtifacts
  }
}

function mapMeasure(row) {
  return {
    id: row.id,
    accidentId: row.accident_id,
    measureType: row.measure_type,
    content: row.content,
    responsible: row.responsible || '',
    dueDate: row.due_date || '',
    verifyMethod: row.verify_method || '',
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    closedAt: row.closed_at || null
  }
}

function mapSession(row) {
  return {
    id: row.id,
    accidentId: row.accident_id,
    method: row.method,
    hypothesis: row.hypothesis || '',
    evidence: parseJson(row.evidence_json, []),
    conclusion: row.conclusion || '',
    createdBy: row.created_by || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}
