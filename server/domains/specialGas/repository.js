import { createHash, randomUUID as systemRandomUUID } from 'node:crypto'

function hashPayload(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function parseJson(value, fallback = {}) {
  try { return JSON.parse(value) } catch { return fallback }
}

function annotationFingerprint(item) {
  if (!item || typeof item !== 'object') return ''
  const keys = ['scenarioUsability', 'failureModes', 'hazopDeviation', 'barrierIndependence', 'lopaQuantifiability', 'certainty']
  return JSON.stringify(keys.map((key) => item[key] ?? null))
}

function computeRoundDisputes(roundRows = []) {
  const byRound = new Map(roundRows.map((row) => [row.round_key, parseJson(row.payload_json, [])]))
  const roundA = Array.isArray(byRound.get('round-a')) ? byRound.get('round-a') : []
  const roundB = Array.isArray(byRound.get('round-b')) ? byRound.get('round-b') : []
  if (roundA.length === 0 || roundB.length === 0) return []
  const mapB = new Map(roundB.map((item) => [String(item.caseId || item.case_id || ''), item]))
  const disputes = []
  for (const left of roundA) {
    const caseId = String(left.caseId || left.case_id || '')
    const right = mapB.get(caseId)
    if (!right) {
      disputes.push({ caseId, status: 'open', reasons: [{ type: 'missing-round-b' }] })
      continue
    }
    if (annotationFingerprint(left) !== annotationFingerprint(right)) {
      disputes.push({ caseId, status: 'open', reasons: [{ type: 'annotation-disagreement' }] })
    }
  }
  return disputes
}

function mapFindingLink(row) {
  if (!row) return null
  return {
    id: row.id,
    runId: row.run_id,
    findingKind: row.finding_kind,
    findingRef: row.finding_ref,
    targetType: row.target_type,
    targetId: row.target_id,
    snapshot: parseJson(row.snapshot_json),
    createdBy: row.created_by,
    createdAt: row.created_at
  }
}

function mapCaseEvidenceLink(row) {
  if (!row) return null
  return {
    id: row.id,
    runId: row.run_id,
    accidentExternalId: row.accident_external_id,
    linkSource: row.link_source,
    payload: parseJson(row.payload_json),
    createdAt: row.created_at
  }
}

export function createSpecialGasRepository(db, { now = () => new Date().toISOString(), randomUUID = systemRandomUUID } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A SQLite database is required')

  function materialFromRow(row) {
    if (!row) return null
    return { id: row.id, version: row.version, status: row.status, payload: parseJson(row.payload_json), sourceHash: row.source_hash, createdAt: row.created_at }
  }

  function equipmentFromRow(row) {
    if (!row) return null
    return { id: row.id, version: row.version, status: row.status, payload: parseJson(row.payload_json), sourceHash: row.source_hash, createdAt: row.created_at }
  }

  function scenarioFromRow(row) {
    if (!row) return null
    return { id: row.id, scenarioKey: row.scenario_key, version: row.version, status: row.status, input: parseJson(row.input_json), inputHash: row.input_hash, createdBy: row.created_by, createdAt: row.created_at }
  }

  function runFromRow(row) {
    if (!row) return null
    return { id: row.id, runKind: row.run_kind, scenarioId: row.scenario_id, status: row.status, modelVersion: row.model_version, inputHash: row.input_hash, result: parseJson(row.result_json), resultHash: row.result_hash, errorCode: row.error_code, errorMessage: row.error_message, createdBy: row.created_by, startedAt: row.started_at, completedAt: row.completed_at }
  }

  function reportFromRow(row) {
    if (!row) return null
    const reportJson = parseJson(row.report_json, {})
    return {
      id: row.id,
      projectId: row.project_id,
      runId: row.run_id,
      reportType: row.report_type,
      status: row.status,
      validationStatus: row.validation_status,
      reportJson: row.report_json || '{}',
      payload: reportJson,
      jsonPath: row.json_path,
      markdownPath: row.markdown_path,
      docxPath: row.docx_path,
      fileHash: row.file_hash,
      frozenSnapshotHash: row.frozen_snapshot_hash,
      handbookHash: row.handbook_hash,
      manifestHash: row.manifest_hash,
      modelVersion: row.model_version,
      resultHash: row.result_hash,
      createdBy: row.created_by,
      createdAt: row.created_at,
      releasedBy: row.released_by,
      releasedAt: row.released_at
    }
  }

  function createVersionedRecord(table, id, payload, status = 'research') {
    const latest = db.prepare(`SELECT MAX(version) AS version FROM ${table} WHERE id = ?`).get(id)
    const version = Number(latest?.version || 0) + 1
    db.prepare(`INSERT INTO ${table} (id, version, status, payload_json, source_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)`).run(id, version, status, JSON.stringify(payload), hashPayload(payload), now())
    return version
  }

  function createScenario(input, { createdBy = null, status = 'research' } = {}) {
    const scenarioKey = String(input?.scenarioKey || `scenario-${randomUUID()}`)
    const latest = db.prepare('SELECT MAX(version) AS version FROM special_gas_scenarios WHERE scenario_key = ?').get(scenarioKey)
    const version = Number(latest?.version || 0) + 1
    const id = String(input?.id || randomUUID())
    const payload = input?.payload === undefined ? input : input.payload
    db.prepare('INSERT INTO special_gas_scenarios (id, scenario_key, version, status, input_json, input_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, scenarioKey, version, status, JSON.stringify(payload), hashPayload(payload), createdBy, now())
    return scenarioFromRow(db.prepare('SELECT * FROM special_gas_scenarios WHERE id = ?').get(id))
  }

  function createAnalysisRun({ id = randomUUID(), runKind = 'analysis', scenarioId = null, status = 'running', modelVersion = 'special-gas-v1', inputHash = '', createdBy = null } = {}) {
    const startedAt = now()
    db.prepare('INSERT INTO special_gas_analysis_runs (id, run_kind, scenario_id, status, model_version, input_hash, result_json, created_by, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, runKind, scenarioId, status, modelVersion, inputHash, '{}', createdBy, startedAt)
    return getAnalysisRun(id)
  }

  function updateAnalysisRun(id, patch = {}) {
    const current = getAnalysisRun(id)
    if (!current) return null
    const result = patch.result === undefined ? current.result : patch.result
    db.prepare(`UPDATE special_gas_analysis_runs SET status = ?, result_json = ?, result_hash = ?, error_code = ?, error_message = ?, completed_at = ? WHERE id = ?`)
      .run(patch.status ?? current.status, JSON.stringify(result || {}), patch.resultHash ?? current.resultHash, patch.errorCode ?? current.errorCode, patch.errorMessage ?? current.errorMessage, patch.completedAt ?? current.completedAt, id)
    return getAnalysisRun(id)
  }

  function getAnalysisRun(id) { return runFromRow(db.prepare('SELECT * FROM special_gas_analysis_runs WHERE id = ?').get(String(id))) }

  return Object.freeze({
    saveMaterial: (record, options = {}) => materialFromRow((() => { const version = createVersionedRecord('special_gas_materials', record.id, record, options.status || record.status || 'research'); return db.prepare('SELECT * FROM special_gas_materials WHERE id = ? AND version = ?').get(record.id, version) })()),
    saveEquipment: (record, options = {}) => equipmentFromRow((() => { const version = createVersionedRecord('special_gas_equipment_templates', record.id, record, options.status || record.status || 'research'); return db.prepare('SELECT * FROM special_gas_equipment_templates WHERE id = ? AND version = ?').get(record.id, version) })()),
    createScenario,
    getScenario: (id) => scenarioFromRow(db.prepare('SELECT * FROM special_gas_scenarios WHERE id = ?').get(String(id))),
    getLatestScenario: (scenarioKey) => scenarioFromRow(db.prepare('SELECT * FROM special_gas_scenarios WHERE scenario_key = ? ORDER BY version DESC LIMIT 1').get(String(scenarioKey))),
    listScenarios: () => db.prepare('SELECT * FROM special_gas_scenarios ORDER BY created_at DESC').all().map(scenarioFromRow),
    createAnalysisRun,
    getAnalysisRun,
    updateAnalysisRun,
    addSensorSample: ({ runId, recordedAt, sourceType, quality = 'synthetic', payload }) => db.prepare('INSERT INTO special_gas_sensor_samples (run_id, recorded_at, source_type, quality, payload_json) VALUES (?, ?, ?, ?, ?)').run(runId, recordedAt, sourceType, quality, JSON.stringify(payload || {})),
    addEvidence: ({ id = randomUUID(), runId, evidenceKind, sourceRef, sourceLocator, text = '', validationStatus = 'candidate', payload = {} }) => { db.prepare('INSERT INTO special_gas_evidence_records (id, run_id, evidence_kind, source_ref, source_locator, text, validation_status, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, runId, evidenceKind, sourceRef, sourceLocator, text, validationStatus, JSON.stringify(payload), now()); return id },
    listEvidence: (runId) => db.prepare('SELECT * FROM special_gas_evidence_records WHERE run_id = ? ORDER BY created_at, id').all(runId).map((row) => ({ id: row.id, runId: row.run_id, evidenceKind: row.evidence_kind, sourceRef: row.source_ref, sourceLocator: row.source_locator, text: row.text, validationStatus: row.validation_status, payload: parseJson(row.payload_json), createdAt: row.created_at })),
    getValidationFixture: (projectId) => {
      const project = db.prepare('SELECT * FROM special_gas_validation_projects WHERE id = ?').get(projectId)
      if (!project) return { projectId, cases: [], rounds: [], userReviews: [], disputes: [], manifest: null, frozen: false }
      const cases = db.prepare('SELECT case_id, material_id, scenario_json, reference_json, selection_order FROM special_gas_validation_cases WHERE project_id = ? ORDER BY selection_order').all(projectId).map((row) => ({ caseId: row.case_id, materialId: row.material_id, scenario: parseJson(row.scenario_json), reference: parseJson(row.reference_json), selectionOrder: row.selection_order }))
      const rounds = db.prepare('SELECT round_key, status, handbook_hash, file_hash, payload_json FROM special_gas_annotation_rounds WHERE project_id = ? ORDER BY round_key').all(projectId).map((row) => ({ roundKey: row.round_key, status: row.status, handbookHash: row.handbook_hash, fileHash: row.file_hash, caseCount: parseJson(row.payload_json, []).length }))
      const userReviews = db.prepare('SELECT case_id, reviewer_id, decision_json FROM special_gas_review_decisions WHERE project_id = ?').all(projectId).map((row) => ({ caseId: row.case_id, reviewerId: row.reviewer_id, status: 'human-reviewed', decision: parseJson(row.decision_json) }))
      const roundPayloads = db.prepare('SELECT round_key, payload_json FROM special_gas_annotation_rounds WHERE project_id = ?').all(projectId)
      const disputes = computeRoundDisputes(roundPayloads)
      const manifest = parseJson(project.manifest_json)
      const manifestHash = hashPayload(manifest)
      const frozenSnapshot = project.frozen_snapshot_hash ? { frozenSnapshotHash: project.frozen_snapshot_hash, frozenAt: project.frozen_at, status: project.status } : null
      return { projectId, handbookHash: project.handbook_hash, manifestHash, manifest, cases, rounds, userReviews, disputes, frozenSnapshot, frozenSnapshotHash: project.frozen_snapshot_hash, frozen: project.status === 'frozen' }
    },
    saveValidationFreeze: (projectId, frozen) => { db.prepare('UPDATE special_gas_validation_projects SET status = ?, frozen_snapshot_hash = ?, frozen_at = ? WHERE id = ?').run('frozen', frozen.frozenSnapshotHash, frozen.frozenAt, projectId); return frozen },
    getLatestValidationReport: (projectId) => reportFromRow(db.prepare("SELECT * FROM special_gas_reports WHERE project_id = ? AND report_type = 'internal-validation' ORDER BY created_at DESC, id DESC LIMIT 1").get(String(projectId))),
    saveReport: (report) => {
      const id = report.id || randomUUID()
      const payload = report.reportPayload || report.payload || (report.reportJson ? parseJson(report.reportJson) : {})
      const reportJson = typeof report.reportJson === 'string' ? report.reportJson : JSON.stringify(payload || {})
      db.prepare('INSERT INTO special_gas_reports (id, project_id, run_id, report_type, status, validation_status, report_json, frozen_snapshot_hash, handbook_hash, manifest_hash, model_version, result_hash, json_path, markdown_path, docx_path, file_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, report.projectId || null, report.runId, report.reportType || 'internal', report.status || 'research', report.validationStatus || 'research', reportJson, report.frozenSnapshotHash || report.snapshotHash || null, report.handbookHash || null, report.manifestHash || null, report.modelVersion || '', report.resultHash || null, report.jsonPath || null, report.markdownPath || null, report.docxPath || null, report.fileHash || hashPayload(payload), report.createdBy || null, now())
      return id
    },
    getLatestReport: (runId) => reportFromRow(db.prepare('SELECT * FROM special_gas_reports WHERE run_id = ? ORDER BY created_at DESC, id DESC LIMIT 1').get(String(runId))),
    getFindingLink: ({ runId, findingKind, findingRef, targetType }) => mapFindingLink(db.prepare('SELECT * FROM special_gas_finding_links WHERE run_id = ? AND finding_kind = ? AND finding_ref = ? AND target_type = ?').get(String(runId), String(findingKind), String(findingRef), String(targetType))),
    listFindingLinks: (runId) => db.prepare('SELECT * FROM special_gas_finding_links WHERE run_id = ? ORDER BY created_at, id').all(String(runId)).map(mapFindingLink),
    saveFindingLink: ({ id = randomUUID(), runId, findingKind, findingRef, targetType, targetId, snapshot = {}, createdBy = null }) => {
      db.prepare('INSERT INTO special_gas_finding_links (id, run_id, finding_kind, finding_ref, target_type, target_id, snapshot_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, runId, findingKind, findingRef, targetType, targetId, JSON.stringify(snapshot || {}), createdBy, now())
      return mapFindingLink(db.prepare('SELECT * FROM special_gas_finding_links WHERE id = ?').get(id))
    },
    listCaseEvidenceLinks: (runId) => db.prepare('SELECT * FROM special_gas_case_evidence_links WHERE run_id = ? ORDER BY created_at, id').all(String(runId)).map(mapCaseEvidenceLink),
    saveCaseEvidenceLink: ({ id = randomUUID(), runId, accidentExternalId, linkSource, payload = {} }) => {
      db.prepare(`
        INSERT INTO special_gas_case_evidence_links (id, run_id, accident_external_id, link_source, payload_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(run_id, accident_external_id, link_source) DO UPDATE SET payload_json = excluded.payload_json
      `).run(id, runId, accidentExternalId, linkSource, JSON.stringify(payload || {}), now())
      return mapCaseEvidenceLink(db.prepare('SELECT * FROM special_gas_case_evidence_links WHERE run_id = ? AND accident_external_id = ? AND link_source = ?').get(runId, accidentExternalId, linkSource))
    }
  })
}
