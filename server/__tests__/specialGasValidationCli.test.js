import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { initializeAuthSchema } from '../auth/schema.js'
import { initializeValidationSchema } from '../validation/schema.js'
import { initializeSpecialGasSchema } from '../domains/specialGas/schema.js'
import { initializeSpecialGasValidationSchema } from '../domains/specialGas/validation/schema.js'
import { initializeSpecialGasReportsSchema } from '../domains/specialGas/reports/schema.js'

const thresholds = { releaseAnalyticRelativeErrorMax: 0.01, massBalanceRelativeResidualMax: 0.005, thresholdCrossingMaeSeconds: 1, interlockSequenceExactMatchRate: 1, fmeaMacroF1: 0.8, hazopMacroF1: 0.75, lopaIndependenceViolationRecall: 1, evidenceCompletenessRate: 0.95, unsupportedConclusionRateMax: 0.05 }

describe('special gas validation CLI', () => {
  it('reports not-ready instead of fabricating a pass without real annotations', () => {
    const root = mkdtempSync(path.join(os.tmpdir(), 's4j-special-gas-cli-'))
    const dbPath = path.join(root, 'cli.sqlite')
    const db = new DatabaseSync(dbPath)
    initializeAuthSchema(db); initializeValidationSchema(db); initializeSpecialGasSchema(db); initializeSpecialGasValidationSchema(db); initializeSpecialGasReportsSchema(db)
    db.prepare('INSERT INTO special_gas_validation_projects (id, status, handbook_hash, manifest_json, frozen_snapshot_hash, created_at, frozen_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run('special-gas-cabinet-v1', 'frozen', 'handbook-from-db', JSON.stringify({ validationThresholds: thresholds }), 'snapshot-from-db', 'now', 'now')
    db.close()
    const result = spawnSync(process.execPath, ['scripts/run-special-gas-validation.mjs', '--project-id', 'special-gas-cabinet-v1'], { cwd: path.resolve('.'), encoding: 'utf8', env: { ...process.env, S4J_DB_PATH: dbPath } })
    const verifyDb = new DatabaseSync(dbPath)
    expect(result.status).toBe(1)
    expect(`${result.stdout}\n${result.stderr}`).toContain('SPECIAL_GAS_VALIDATION_NOT_READY')
    expect(verifyDb.prepare('SELECT COUNT(*) AS count FROM special_gas_analysis_runs').get().count).toBe(1)
    expect(verifyDb.prepare('SELECT COUNT(*) AS count FROM special_gas_reports').get().count).toBe(0)
    verifyDb.close()
    rmSync(root, { recursive: true, force: true })
  })
})
