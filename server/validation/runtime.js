import { randomUUID as nodeRandomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { loadValidationSnapshot } from './freeze.js'
import { buildValidationReport } from './report.js'
import { runInternalValidation } from './runValidation.js'

function runtimeError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function safeSegment(value, label) {
  const segment = String(value || '').trim()
  if (!/^[a-z0-9][a-z0-9._-]{0,120}$/i.test(segment)) {
    throw runtimeError('VALIDATION_NOT_FOUND', `${label}无效。`)
  }
  return segment
}

function readAlgorithmArtifacts(workRoot, projectId, body = {}, { allowInlineArtifacts = false } = {}) {
  if (allowInlineArtifacts && body.algorithmArtifacts && typeof body.algorithmArtifacts === 'object') return body.algorithmArtifacts
  const artifactFile = String(body.artifactFile || 'algorithm-artifacts.json').trim()
  if (path.basename(artifactFile) !== artifactFile || !artifactFile.toLowerCase().endsWith('.json')) {
    throw runtimeError('VALIDATION_ARTIFACTS_REQUIRED', '算法工件文件名无效。')
  }
  const artifactPath = path.join(workRoot, projectId, artifactFile)
  try {
    return JSON.parse(readFileSync(artifactPath, 'utf8'))
  } catch {
    throw runtimeError('VALIDATION_ARTIFACTS_REQUIRED', `缺少可读取的算法工件：${artifactPath}`)
  }
}

function modelKey(model) {
  return `${String(model?.id || '').trim()}@${String(model?.version || '').trim()}`
}

export function createValidationRuntime(db, options = {}) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A SQLite database is required')
  const snapshotRoot = path.resolve(options.snapshotRoot || path.join(process.cwd(), 'server', 'validation', 'snapshots'))
  const workRoot = path.resolve(options.workRoot || path.join(process.cwd(), 'server', 'validation', 'work'))
  const reportRoot = path.resolve(options.reportRoot || path.join(process.cwd(), 'server', 'validation', 'reports'))
  const randomUUID = options.randomUUID || nodeRandomUUID
  const now = options.now || (() => new Date().toISOString())
  const loadSnapshot = options.loadSnapshot || loadValidationSnapshot
  const runValidation = options.runValidation || runInternalValidation
  const buildReport = options.buildReport || buildValidationReport
  const allowInlineArtifacts = options.allowInlineArtifacts === true
  const modelRecords = new Map((options.modelRecords || []).map((record) => [modelKey(record), record]))

  function getProject(projectId) {
    const row = db.prepare('SELECT * FROM validation_projects WHERE id = ?').get(projectId)
    if (!row) throw runtimeError('VALIDATION_NOT_FOUND', '验证项目不存在。')
    return row
  }

  function runProject(rawProjectId, body = {}, context = {}) {
    const projectId = safeSegment(rawProjectId, '验证项目')
    const project = getProject(projectId)
    if (!['frozen', 'validation-ready', 'validation-failed'].includes(project.status)) {
      throw runtimeError('VALIDATION_NOT_READY', '验证数据尚未冻结，不能运行。')
    }
    const snapshot = loadSnapshot(path.join(snapshotRoot, projectId))
    const algorithmArtifacts = readAlgorithmArtifacts(workRoot, projectId, body, { allowInlineArtifacts })
    const startedAt = now()
    const result = runValidation({
      snapshot,
      algorithmArtifacts,
      thresholds: body.thresholds,
      bootstrapIterations: body.bootstrapIterations || 1000
    })
    const report = buildReport(result)
    const runId = safeSegment(randomUUID(), '运行 ID')
    const reportId = safeSegment(randomUUID(), '报告 ID')
    const outputDirectory = path.join(reportRoot, projectId, runId)
    mkdirSync(outputDirectory, { recursive: true })
    const jsonPath = path.join(outputDirectory, 'validation-report.json')
    const markdownPath = path.join(outputDirectory, 'validation-report.md')
    writeFileSync(jsonPath, report.json, { encoding: 'utf8', flag: 'wx' })
    writeFileSync(markdownPath, report.markdown, { encoding: 'utf8', flag: 'wx' })
    const completedAt = now()

    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare(`
        INSERT INTO validation_runs (
          id, project_id, status, algorithm_version, feature_schema_version,
          dataset_signature, snapshot_hash, thresholds_json, metrics_json,
          failures_json, exit_code, created_by, started_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        runId,
        projectId,
        result.validationStatus,
        result.metadata?.algorithmVersion || project.algorithm_version,
        result.metadata?.featureSchemaVersion || project.feature_schema_version,
        result.metadata?.datasetSignature || project.dataset_signature,
        result.metadata?.snapshotHash || snapshot.manifest?.snapshotHash || '',
        JSON.stringify(result.thresholds || {}),
        JSON.stringify(result.metrics || {}),
        JSON.stringify(result.failures || []),
        Number(result.exitCode),
        context.userId || null,
        startedAt,
        completedAt
      )
      db.prepare(`
        INSERT INTO validation_reports (
          id, project_id, run_id, status, report_type, json_path,
          markdown_path, file_hash, created_at
        ) VALUES (?, ?, ?, 'ready', 'internal', ?, ?, ?, ?)
      `).run(reportId, projectId, runId, jsonPath, markdownPath, report.fileHash, completedAt)
      db.prepare('UPDATE validation_projects SET status = ?, updated_at = ? WHERE id = ?')
        .run(result.exitCode === 0 ? 'validation-ready' : 'validation-failed', completedAt, projectId)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }

    return {
      projectId,
      runId,
      reportId,
      status: result.status,
      validationStatus: result.validationStatus,
      exitCode: Number(result.exitCode),
      failures: result.failures || [],
      report: { jsonPath, markdownPath, fileHash: report.fileHash }
    }
  }

  function releaseReport(rawReportId, body = {}, context = {}) {
    const reportId = safeSegment(rawReportId, '验证报告')
    const row = db.prepare(`
      SELECT r.*, v.status run_status, v.exit_code, v.dataset_signature,
        v.algorithm_version, v.feature_schema_version, v.snapshot_hash
      FROM validation_reports r
      JOIN validation_runs v ON v.id = r.run_id
      WHERE r.id = ?
    `).get(reportId)
    if (!row) throw runtimeError('VALIDATION_NOT_FOUND', '验证报告不存在。')
    if (row.status === 'released') {
      return {
        status: 'released',
        validationStatus: 'internally-validated',
        reportId,
        models: db.prepare('SELECT model_id id, model_version version FROM model_releases WHERE validation_report_id = ? ORDER BY model_id').all(reportId)
      }
    }
    if (row.status !== 'ready' || Number(row.exit_code) !== 0 || row.run_status !== 'internally-validated') {
      throw runtimeError('VALIDATION_NOT_READY', '验证门槛未全部通过，不能发布模型状态。')
    }
    if (row.report_type !== 'internal') {
      throw runtimeError('VALIDATION_RELEASE_INVALID', '内部验证流程只能发布 internally-validated。')
    }
    const targets = Array.isArray(body.models) ? body.models : []
    if (targets.length === 0) throw runtimeError('VALIDATION_RELEASE_INVALID', '必须指定要绑定验证报告的模型。')
    const normalizedTargets = targets.map((target) => {
      const id = String(target?.id || '').trim()
      const version = String(target?.version || '').trim()
      if (!id || !version || (modelRecords.size > 0 && !modelRecords.has(`${id}@${version}`))) {
        throw runtimeError('VALIDATION_RELEASE_INVALID', `模型登记不存在：${id || 'unknown'}@${version || 'unknown'}`)
      }
      return { id, version }
    })
    const releasedAt = now()
    const releasedBy = String(context.userId || '').trim()
    if (!releasedBy) throw runtimeError('VALIDATION_RELEASE_INVALID', '发布人不能为空。')

    db.exec('BEGIN IMMEDIATE')
    try {
      for (const target of normalizedTargets) {
        const existing = db.prepare('SELECT validation_report_id FROM model_releases WHERE model_id = ? AND model_version = ?')
          .get(target.id, target.version)
        if (existing && existing.validation_report_id !== reportId) {
          throw runtimeError('VALIDATION_RELEASE_INVALID', `模型 ${target.id}@${target.version} 已绑定其他验证报告。`)
        }
        if (!existing) {
          db.prepare(`
            INSERT INTO model_releases (
              model_id, model_version, release_status, validation_report_id,
              dataset_signature, algorithm_version, feature_schema_version,
              released_by, released_at
            ) VALUES (?, ?, 'internally-validated', ?, ?, ?, ?, ?, ?)
          `).run(
            target.id,
            target.version,
            reportId,
            row.dataset_signature,
            row.algorithm_version,
            row.feature_schema_version,
            releasedBy,
            releasedAt
          )
        }
      }
      db.prepare(`
        UPDATE validation_reports
        SET status = 'released', released_by = ?, released_at = ?
        WHERE id = ?
      `).run(releasedBy, releasedAt, reportId)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }

    return {
      status: 'released',
      validationStatus: 'internally-validated',
      reportId,
      releasedAt,
      models: normalizedTargets
    }
  }

  return { runProject, releaseReport }
}

export { readAlgorithmArtifacts, runtimeError }
