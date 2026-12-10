import { afterEach, describe, expect, it } from 'vitest'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { initializeAuthSchema } from '../auth/schema.js'
import { createValidationService } from '../validation/service.js'
import { initializeValidationSchema } from '../validation/schema.js'

const temporaryDirectories = []

function createHarness({ exitCode = 0 } = {}) {
  const db = new DatabaseSync(':memory:')
  initializeAuthSchema(db)
  initializeValidationSchema(db)
  const now = '2026-07-13T14:00:00.000Z'
  db.prepare(`
    INSERT INTO users (
      id, username, display_name, password_hash, password_salt, password_params,
      role_id, is_active, failed_attempts, must_change_password, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'admin', 1, 0, 0, ?, ?)
  `).run('admin-1', 'admin', '管理员', 'hash', 'salt', '{}', now, now)
  db.prepare(`
    INSERT INTO validation_projects (
      id, version, status, dataset_signature, seed, handbook_hash,
      algorithm_version, feature_schema_version, thresholds_json,
      selection_manifest_json, created_by, created_at, updated_at, frozen_at
    ) VALUES (?, 1, 'frozen', ?, 20260713, 'handbook-hash', ?, ?, '{}', '{}', ?, ?, ?, ?)
  `).run('project-1', 'dataset-v1', 'algorithm-v1', 'features-v1', 'admin-1', now, now, now)
  const root = mkdtempSync(path.join(os.tmpdir(), 's4j-validation-runtime-'))
  temporaryDirectories.push(root)
  const ids = ['run-1', 'report-1', 'run-2', 'report-2']
  const result = {
    projectId: 'project-1',
    validationStatus: exitCode === 0 ? 'internally-validated' : 'research',
    status: exitCode === 0 ? 'passed' : 'failed',
    exitCode,
    metadata: {
      snapshotHash: 'snapshot-v1',
      datasetSignature: 'dataset-v1',
      algorithmVersion: 'algorithm-v1',
      featureSchemaVersion: 'features-v1'
    },
    thresholds: {},
    metrics: { retrieval: { test: {} }, trace: { test: {} } },
    confidenceIntervals: {},
    failures: exitCode === 0 ? [] : [{ code: 'FAILED_GATE', message: '门槛未通过。' }],
    failedExamples: { retrieval: [], trace: [] },
    limitations: ['仅限内部验证。']
  }
  return {
    db,
    root,
    result,
    options: {
      snapshotRoot: path.join(root, 'snapshots'),
      reportRoot: path.join(root, 'reports'),
      allowInlineArtifacts: true,
      randomUUID: () => ids.shift(),
      now: () => now,
      loadSnapshot: () => ({ manifest: { projectId: 'project-1' }, files: {} }),
      runValidation: () => result,
      buildReport: () => ({
        json: `${JSON.stringify(result)}\n`,
        markdown: '# 内部验证报告\n',
        fileHash: 'a'.repeat(64)
      }),
      modelRecords: [
        { id: 'hybrid-retrieval', version: '1.0.0' },
        { id: 'accimap-trace', version: '1.0.0' }
      ]
    }
  }
}

afterEach(() => {
  while (temporaryDirectories.length) rmSync(temporaryDirectories.pop(), { recursive: true, force: true })
})

describe('validation runtime persistence and release gates', () => {
  it('persists a run and UTF-8 JSON/Markdown report before releasing internal status', async () => {
    const { createValidationRuntime } = await import('../validation/runtime.js')
    const { db, options } = createHarness()
    const runtime = createValidationRuntime(db, options)

    const run = runtime.runProject('project-1', { algorithmArtifacts: { retrieval: [], trace: [] } }, { userId: 'admin-1' })

    expect(run).toMatchObject({
      runId: 'run-1', reportId: 'report-1', exitCode: 0, validationStatus: 'internally-validated'
    })
    expect(db.prepare('SELECT status, exit_code FROM validation_runs WHERE id = ?').get('run-1'))
      .toEqual({ status: 'internally-validated', exit_code: 0 })
    const reportRow = db.prepare('SELECT status, json_path, markdown_path, file_hash FROM validation_reports WHERE id = ?').get('report-1')
    expect(reportRow).toMatchObject({ status: 'ready', file_hash: 'a'.repeat(64) })
    expect(readFileSync(reportRow.json_path, 'utf8')).toContain('internally-validated')
    expect(readFileSync(reportRow.markdown_path, 'utf8')).toContain('内部验证报告')

    const released = runtime.releaseReport('report-1', {
      releaseStatus: 'qualified',
      models: [
        { id: 'hybrid-retrieval', version: '1.0.0' },
        { id: 'accimap-trace', version: '1.0.0' }
      ]
    }, { userId: 'admin-1' })

    expect(released).toMatchObject({ status: 'released', validationStatus: 'internally-validated' })
    expect(db.prepare('SELECT DISTINCT release_status FROM model_releases').all())
      .toEqual([{ release_status: 'internally-validated' }])
    expect(createValidationService(db).getReleasedReport('report-1')).toMatchObject({
      id: 'report-1',
      reportType: 'internal',
      validationStatus: 'internally-validated',
      exitCode: 0
    })
  })

  it('keeps failed runs in research and refuses to create release rows', async () => {
    const { createValidationRuntime } = await import('../validation/runtime.js')
    const { db, options } = createHarness({ exitCode: 1 })
    const runtime = createValidationRuntime(db, options)
    const run = runtime.runProject('project-1', { algorithmArtifacts: { retrieval: [], trace: [] } }, { userId: 'admin-1' })

    expect(run).toMatchObject({ exitCode: 1, validationStatus: 'research' })
    expect(() => runtime.releaseReport(run.reportId, {
      models: [{ id: 'hybrid-retrieval', version: '1.0.0' }]
    }, { userId: 'admin-1' })).toThrow(/门槛/)
    expect(db.prepare('SELECT COUNT(*) count FROM model_releases').get().count).toBe(0)
  })

  it('does not accept client-supplied inline algorithm artifacts unless explicitly enabled', async () => {
    const { createValidationRuntime } = await import('../validation/runtime.js')
    const { db, options } = createHarness()
    const runtime = createValidationRuntime(db, { ...options, allowInlineArtifacts: false })

    expect(() => runtime.runProject('project-1', {
      algorithmArtifacts: { snapshotHash: 'forged', retrieval: [], trace: [] }
    }, { userId: 'admin-1' })).toThrow(/算法工件/)
    expect(db.prepare('SELECT COUNT(*) count FROM validation_runs').get().count).toBe(0)
  })

  it('overlays only released records whose dataset and versions still match', async () => {
    const { createModelReleaseRegistry } = await import('../services/workbench/modelReleaseRegistry.js')
    const { db, options } = createHarness()
    const { createValidationRuntime } = await import('../validation/runtime.js')
    const runtime = createValidationRuntime(db, options)
    const run = runtime.runProject('project-1', { algorithmArtifacts: { retrieval: [], trace: [] } }, { userId: 'admin-1' })
    runtime.releaseReport(run.reportId, {
      models: [{ id: 'hybrid-retrieval', version: '1.0.0' }]
    }, { userId: 'admin-1' })

    const baseModels = [
      { id: 'hybrid-retrieval', version: '1.0.0', releaseStatus: 'research', validationReportId: null },
      { id: 'accimap-trace', version: '1.0.0', releaseStatus: 'research', validationReportId: null }
    ]
    const registry = createModelReleaseRegistry(db)

    expect(registry.overlay(baseModels, { datasetSignature: 'dataset-v1' })).toEqual([
      expect.objectContaining({
        id: 'hybrid-retrieval', releaseStatus: 'internally-validated', validationReportId: 'report-1'
      }),
      expect.objectContaining({ id: 'accimap-trace', releaseStatus: 'research' })
    ])
    expect(registry.overlay(baseModels, { datasetSignature: 'changed-dataset' })[0])
      .toMatchObject({ releaseStatus: 'research', validationReportId: null })
  })
})
