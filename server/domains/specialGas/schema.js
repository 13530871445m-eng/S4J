export const SPECIAL_GAS_SCHEMA_VERSION = 5

const SPECIAL_GAS_MIGRATION_NAME = 'special-gas-domain-v1'

function createSpecialGasTables(db) {
  db.exec(`
    CREATE TABLE special_gas_materials (
      id TEXT NOT NULL,
      version INTEGER NOT NULL,
      status TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      source_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (id, version)
    );
    CREATE TABLE special_gas_equipment_templates (
      id TEXT NOT NULL,
      version INTEGER NOT NULL,
      status TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      source_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (id, version)
    );
    CREATE TABLE special_gas_scenarios (
      id TEXT PRIMARY KEY,
      scenario_key TEXT NOT NULL,
      version INTEGER NOT NULL,
      status TEXT NOT NULL,
      input_json TEXT NOT NULL,
      input_hash TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (scenario_key, version),
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE TABLE special_gas_analysis_runs (
      id TEXT PRIMARY KEY,
      run_kind TEXT NOT NULL,
      scenario_id TEXT,
      status TEXT NOT NULL,
      model_version TEXT NOT NULL,
      input_hash TEXT NOT NULL,
      result_json TEXT NOT NULL DEFAULT '{}',
      result_hash TEXT,
      error_code TEXT,
      error_message TEXT,
      created_by TEXT,
      started_at TEXT NOT NULL,
      completed_at TEXT,
      FOREIGN KEY (scenario_id) REFERENCES special_gas_scenarios(id) ON DELETE RESTRICT,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE TABLE special_gas_sensor_samples (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      source_type TEXT NOT NULL,
      quality TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      FOREIGN KEY (run_id) REFERENCES special_gas_analysis_runs(id) ON DELETE CASCADE
    );
    CREATE TABLE special_gas_evidence_records (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      evidence_kind TEXT NOT NULL,
      source_ref TEXT NOT NULL,
      source_locator TEXT NOT NULL,
      text TEXT NOT NULL,
      validation_status TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (run_id) REFERENCES special_gas_analysis_runs(id) ON DELETE CASCADE
    );
    CREATE TABLE special_gas_reports (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      report_type TEXT NOT NULL,
      status TEXT NOT NULL,
      validation_status TEXT NOT NULL,
      json_path TEXT,
      markdown_path TEXT,
      docx_path TEXT,
      file_hash TEXT NOT NULL,
      created_by TEXT,
      released_by TEXT,
      created_at TEXT NOT NULL,
      released_at TEXT,
      FOREIGN KEY (run_id) REFERENCES special_gas_analysis_runs(id) ON DELETE RESTRICT
    );
    CREATE INDEX idx_special_gas_scenarios_key ON special_gas_scenarios(scenario_key, version DESC);
    CREATE INDEX idx_special_gas_runs_scenario ON special_gas_analysis_runs(scenario_id, started_at DESC);
    CREATE INDEX idx_special_gas_evidence_run ON special_gas_evidence_records(run_id, created_at);
  `)
}

export function initializeSpecialGasSchema(db, { now = () => new Date().toISOString() } = {}) {
  if (!db || typeof db.exec !== 'function') throw new TypeError('A SQLite database is required')
  db.exec('PRAGMA foreign_keys = ON')
  const migrationTable = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get()
  if (!migrationTable) throw new Error('Authentication schema must be initialized before special gas schema')
  const existing = db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get(SPECIAL_GAS_SCHEMA_VERSION)
  if (existing) return { appliedVersions: [] }
  db.exec('BEGIN IMMEDIATE')
  try {
    createSpecialGasTables(db)
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
      .run(SPECIAL_GAS_SCHEMA_VERSION, SPECIAL_GAS_MIGRATION_NAME, now())
    db.exec('COMMIT')
    return { appliedVersions: [SPECIAL_GAS_SCHEMA_VERSION] }
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

