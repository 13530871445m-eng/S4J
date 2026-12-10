export const SPECIAL_GAS_VALIDATION_SCHEMA_VERSION = 6

function createTables(db) {
  db.exec(`
    CREATE TABLE special_gas_validation_projects (
      id TEXT PRIMARY KEY, status TEXT NOT NULL, handbook_hash TEXT NOT NULL, manifest_json TEXT NOT NULL,
      frozen_snapshot_hash TEXT, created_by TEXT, created_at TEXT NOT NULL, frozen_at TEXT,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );
    CREATE TABLE special_gas_validation_cases (
      project_id TEXT NOT NULL, case_id TEXT NOT NULL, material_id TEXT NOT NULL, scenario_json TEXT NOT NULL,
      reference_json TEXT NOT NULL, selection_order INTEGER NOT NULL, PRIMARY KEY (project_id, case_id),
      FOREIGN KEY (project_id) REFERENCES special_gas_validation_projects(id) ON DELETE CASCADE
    );
    CREATE TABLE special_gas_annotation_rounds (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, round_key TEXT NOT NULL, status TEXT NOT NULL,
      handbook_hash TEXT NOT NULL, file_hash TEXT, payload_json TEXT NOT NULL DEFAULT '[]', imported_at TEXT,
      UNIQUE (project_id, round_key), FOREIGN KEY (project_id) REFERENCES special_gas_validation_projects(id) ON DELETE CASCADE
    );
    CREATE TABLE special_gas_review_decisions (
      id TEXT PRIMARY KEY, project_id TEXT NOT NULL, case_id TEXT NOT NULL, reviewer_id TEXT NOT NULL,
      decision_json TEXT NOT NULL, rationale TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE (project_id, case_id),
      FOREIGN KEY (project_id, case_id) REFERENCES special_gas_validation_cases(project_id, case_id) ON DELETE CASCADE,
      FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE RESTRICT
    );
  `)
}

export function initializeSpecialGasValidationSchema(db, { now = () => new Date().toISOString() } = {}) {
  const exists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get()
  if (!exists) throw new Error('Authentication schema must be initialized before special gas validation schema')
  if (db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get(SPECIAL_GAS_VALIDATION_SCHEMA_VERSION)) return { appliedVersions: [] }
  db.exec('BEGIN IMMEDIATE')
  try {
    createTables(db)
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(SPECIAL_GAS_VALIDATION_SCHEMA_VERSION, 'special-gas-validation-v1', now())
    db.exec('COMMIT')
    return { appliedVersions: [SPECIAL_GAS_VALIDATION_SCHEMA_VERSION] }
  } catch (error) { db.exec('ROLLBACK'); throw error }
}

