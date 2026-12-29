import {
  SPECIAL_GAS_BRIDGE_MIGRATION_NAME,
  SPECIAL_GAS_BRIDGE_SCHEMA_VERSION
} from '../../../shared/domain/specialGas/bridgeContract.js'

function tableExists(db, name) {
  return Boolean(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name = ?").get(name))
}

function columnNames(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name)
}

function createFindingLinkTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS special_gas_finding_links (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      finding_kind TEXT NOT NULL,
      finding_ref TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      created_by TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (run_id, finding_kind, finding_ref, target_type),
      CHECK (finding_kind IN ('fmea', 'hazop', 'lopa-gap', 'interlock', 'rule-check', 'consequence')),
      CHECK (target_type IN ('risk-point', 'measure')),
      FOREIGN KEY (run_id) REFERENCES special_gas_analysis_runs(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS special_gas_case_evidence_links (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      accident_external_id TEXT NOT NULL,
      link_source TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      UNIQUE (run_id, accident_external_id, link_source),
      FOREIGN KEY (run_id) REFERENCES special_gas_analysis_runs(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_special_gas_finding_links_run
      ON special_gas_finding_links (run_id, finding_kind);
    CREATE INDEX IF NOT EXISTS idx_special_gas_case_evidence_run
      ON special_gas_case_evidence_links (run_id, accident_external_id);
  `)
}

function createBridgedMeasuresTable(db, tableName = 'accident_measures') {
  db.exec(`
    CREATE TABLE ${tableName} (
      id TEXT PRIMARY KEY,
      accident_id TEXT,
      measure_type TEXT NOT NULL,
      content TEXT NOT NULL,
      responsible TEXT,
      due_date TEXT,
      verify_method TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      closed_at TEXT,
      source_domain TEXT NOT NULL DEFAULT 'accident',
      source_ref_id TEXT,
      finding_link_id TEXT,
      CHECK (accident_id IS NOT NULL OR source_ref_id IS NOT NULL),
      CHECK (source_domain IN ('accident', 'special-gas', 'risk-point'))
    );
  `)
}

function rebuildAccidentMeasures(db) {
  if (!tableExists(db, 'accident_measures')) {
    createBridgedMeasuresTable(db)
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_accident_measures_accident
        ON accident_measures (accident_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_accident_measures_source
        ON accident_measures (source_domain, status, updated_at DESC);
    `)
    return { rebuilt: false, created: true }
  }

  const columns = columnNames(db, 'accident_measures')
  const alreadyBridged = columns.includes('source_domain') && columns.includes('source_ref_id') && columns.includes('finding_link_id')
  if (alreadyBridged) {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_accident_measures_accident
        ON accident_measures (accident_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_accident_measures_source
        ON accident_measures (source_domain, status, updated_at DESC);
    `)
    return { rebuilt: false, created: false }
  }

  db.exec('PRAGMA foreign_keys = OFF')
  createBridgedMeasuresTable(db, 'accident_measures_v8')
  db.exec(`
    INSERT INTO accident_measures_v8 (
      id, accident_id, measure_type, content, responsible, due_date, verify_method,
      status, created_at, updated_at, closed_at, source_domain, source_ref_id, finding_link_id
    )
    SELECT
      id, accident_id, measure_type, content, responsible, due_date, verify_method,
      status, created_at, updated_at, closed_at, 'accident', accident_id, NULL
    FROM accident_measures;
    DROP TABLE accident_measures;
    ALTER TABLE accident_measures_v8 RENAME TO accident_measures;
    CREATE INDEX IF NOT EXISTS idx_accident_measures_accident
      ON accident_measures (accident_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_accident_measures_source
      ON accident_measures (source_domain, status, updated_at DESC);
  `)
  db.exec('PRAGMA foreign_keys = ON')
  return { rebuilt: true, created: false }
}

export function initializeSpecialGasBridgeSchema(db, { now = () => new Date().toISOString() } = {}) {
  if (!db || typeof db.exec !== 'function') throw new TypeError('A SQLite database is required')
  db.exec('PRAGMA foreign_keys = ON')
  const migrationTable = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get()
  if (!migrationTable) throw new Error('Authentication schema must be initialized before special gas bridge schema')
  if (!tableExists(db, 'special_gas_analysis_runs')) {
    throw new Error('Special gas schema must be initialized before special gas bridge schema')
  }
  const existing = db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get(SPECIAL_GAS_BRIDGE_SCHEMA_VERSION)
  if (existing) {
    createFindingLinkTables(db)
    rebuildAccidentMeasures(db)
    return { appliedVersions: [] }
  }

  db.exec('BEGIN IMMEDIATE')
  try {
    rebuildAccidentMeasures(db)
    createFindingLinkTables(db)
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
      .run(SPECIAL_GAS_BRIDGE_SCHEMA_VERSION, SPECIAL_GAS_BRIDGE_MIGRATION_NAME, now())
    db.exec('COMMIT')
    return { appliedVersions: [SPECIAL_GAS_BRIDGE_SCHEMA_VERSION] }
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export { SPECIAL_GAS_BRIDGE_SCHEMA_VERSION }
