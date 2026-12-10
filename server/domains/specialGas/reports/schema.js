export const SPECIAL_GAS_REPORT_SCHEMA_VERSION = 7

function addReportPayloadMetadata(db) {
  db.exec(`
    ALTER TABLE special_gas_reports ADD COLUMN project_id TEXT;
    ALTER TABLE special_gas_reports ADD COLUMN report_json TEXT NOT NULL DEFAULT '{}';
    ALTER TABLE special_gas_reports ADD COLUMN frozen_snapshot_hash TEXT;
    ALTER TABLE special_gas_reports ADD COLUMN handbook_hash TEXT;
    ALTER TABLE special_gas_reports ADD COLUMN manifest_hash TEXT;
    ALTER TABLE special_gas_reports ADD COLUMN model_version TEXT NOT NULL DEFAULT '';
    ALTER TABLE special_gas_reports ADD COLUMN result_hash TEXT;
  `)
  db.exec('CREATE INDEX idx_special_gas_reports_project ON special_gas_reports(project_id, created_at DESC)')
}

export function initializeSpecialGasReportsSchema(db, { now = () => new Date().toISOString() } = {}) {
  if (!db || typeof db.exec !== 'function') throw new TypeError('A SQLite database is required')
  const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get()
  if (!exists) throw new Error('Authentication schema must be initialized before special gas report schema')
  if (db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get(SPECIAL_GAS_REPORT_SCHEMA_VERSION)) return { appliedVersions: [] }
  db.exec('BEGIN IMMEDIATE')
  try {
    addReportPayloadMetadata(db)
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(SPECIAL_GAS_REPORT_SCHEMA_VERSION, 'special-gas-report-payload-v1', now())
    db.exec('COMMIT')
    return { appliedVersions: [SPECIAL_GAS_REPORT_SCHEMA_VERSION] }
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

