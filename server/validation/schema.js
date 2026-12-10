export const VALIDATION_SCHEMA_VERSION = 4

function createValidationTables(db) {
  db.exec(`
    CREATE TABLE validation_projects (
      id TEXT PRIMARY KEY,
      version INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'draft',
      dataset_signature TEXT NOT NULL,
      seed INTEGER NOT NULL,
      handbook_hash TEXT,
      algorithm_version TEXT NOT NULL DEFAULT '',
      feature_schema_version TEXT NOT NULL DEFAULT '',
      thresholds_json TEXT NOT NULL DEFAULT '{}',
      selection_manifest_json TEXT NOT NULL DEFAULT '{}',
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      frozen_at TEXT,
      UNIQUE (id, version),
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE validation_cases (
      project_id TEXT NOT NULL,
      case_id TEXT NOT NULL,
      accident_id TEXT NOT NULL,
      duplicate_group TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      partition_name TEXT NOT NULL,
      raw_json TEXT NOT NULL,
      candidate_pool_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'selected',
      selection_order INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (project_id, case_id),
      UNIQUE (project_id, accident_id),
      FOREIGN KEY (project_id) REFERENCES validation_projects(id) ON DELETE CASCADE
    );

    CREATE TABLE annotation_rounds (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      round_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      file_hash TEXT,
      handbook_hash TEXT NOT NULL,
      annotator_id TEXT,
      annotation_source TEXT NOT NULL DEFAULT 'ai',
      imported_at TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (project_id, round_key),
      FOREIGN KEY (project_id) REFERENCES validation_projects(id) ON DELETE CASCADE,
      FOREIGN KEY (annotator_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE retrieval_judgments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      round_key TEXT NOT NULL,
      case_id TEXT NOT NULL,
      candidate_id TEXT NOT NULL,
      relevance_grade INTEGER NOT NULL CHECK (relevance_grade BETWEEN 0 AND 3),
      reason TEXT NOT NULL,
      evidence_json TEXT NOT NULL,
      certainty TEXT NOT NULL DEFAULT 'normal',
      created_at TEXT NOT NULL,
      UNIQUE (project_id, round_key, case_id, candidate_id),
      FOREIGN KEY (project_id, case_id) REFERENCES validation_cases(project_id, case_id) ON DELETE CASCADE
    );

    CREATE TABLE trace_nodes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      round_key TEXT NOT NULL,
      case_id TEXT NOT NULL,
      node_key TEXT NOT NULL,
      node_type TEXT NOT NULL,
      level_id TEXT NOT NULL,
      label TEXT NOT NULL,
      reason TEXT NOT NULL,
      evidence_json TEXT NOT NULL,
      uncertainty_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE (project_id, round_key, case_id, node_key),
      FOREIGN KEY (project_id, case_id) REFERENCES validation_cases(project_id, case_id) ON DELETE CASCADE
    );

    CREATE TABLE trace_edges (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      round_key TEXT NOT NULL,
      case_id TEXT NOT NULL,
      source_node_id TEXT NOT NULL,
      target_node_id TEXT NOT NULL,
      relation_type TEXT NOT NULL,
      reason TEXT NOT NULL,
      evidence_json TEXT NOT NULL,
      requires_review INTEGER NOT NULL DEFAULT 0 CHECK (requires_review IN (0, 1)),
      created_at TEXT NOT NULL,
      FOREIGN KEY (project_id, case_id) REFERENCES validation_cases(project_id, case_id) ON DELETE CASCADE,
      FOREIGN KEY (source_node_id) REFERENCES trace_nodes(id) ON DELETE CASCADE,
      FOREIGN KEY (target_node_id) REFERENCES trace_nodes(id) ON DELETE CASCADE
    );

    CREATE TABLE review_decisions (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      case_id TEXT NOT NULL,
      reviewer_id TEXT NOT NULL,
      decision TEXT NOT NULL,
      rationale TEXT NOT NULL,
      decision_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (project_id, case_id),
      FOREIGN KEY (project_id, case_id) REFERENCES validation_cases(project_id, case_id) ON DELETE CASCADE,
      FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE RESTRICT
    );

    CREATE TABLE validation_runs (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      status TEXT NOT NULL,
      algorithm_version TEXT NOT NULL,
      feature_schema_version TEXT NOT NULL,
      dataset_signature TEXT NOT NULL,
      snapshot_hash TEXT NOT NULL,
      thresholds_json TEXT NOT NULL,
      metrics_json TEXT NOT NULL DEFAULT '{}',
      failures_json TEXT NOT NULL DEFAULT '[]',
      exit_code INTEGER,
      created_by TEXT,
      started_at TEXT NOT NULL,
      completed_at TEXT,
      FOREIGN KEY (project_id) REFERENCES validation_projects(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE validation_reports (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      run_id TEXT NOT NULL,
      status TEXT NOT NULL,
      report_type TEXT NOT NULL DEFAULT 'internal',
      json_path TEXT NOT NULL,
      markdown_path TEXT NOT NULL,
      file_hash TEXT NOT NULL,
      released_by TEXT,
      created_at TEXT NOT NULL,
      released_at TEXT,
      FOREIGN KEY (project_id) REFERENCES validation_projects(id) ON DELETE CASCADE,
      FOREIGN KEY (run_id) REFERENCES validation_runs(id) ON DELETE CASCADE,
      FOREIGN KEY (released_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE model_releases (
      model_id TEXT NOT NULL,
      model_version TEXT NOT NULL,
      release_status TEXT NOT NULL,
      validation_report_id TEXT NOT NULL,
      dataset_signature TEXT NOT NULL,
      algorithm_version TEXT NOT NULL,
      feature_schema_version TEXT NOT NULL,
      released_by TEXT NOT NULL,
      released_at TEXT NOT NULL,
      PRIMARY KEY (model_id, model_version),
      FOREIGN KEY (validation_report_id) REFERENCES validation_reports(id) ON DELETE RESTRICT,
      FOREIGN KEY (released_by) REFERENCES users(id) ON DELETE RESTRICT
    );

    CREATE INDEX idx_validation_projects_status ON validation_projects(status, updated_at);
    CREATE INDEX idx_validation_cases_partition ON validation_cases(project_id, partition_name, difficulty);
    CREATE INDEX idx_validation_cases_status ON validation_cases(project_id, status);
    CREATE INDEX idx_annotation_rounds_status ON annotation_rounds(project_id, status);
    CREATE INDEX idx_retrieval_judgments_case ON retrieval_judgments(project_id, case_id, round_key);
    CREATE INDEX idx_trace_nodes_case ON trace_nodes(project_id, case_id, round_key);
    CREATE INDEX idx_trace_edges_case ON trace_edges(project_id, case_id, round_key);
    CREATE INDEX idx_review_decisions_project ON review_decisions(project_id, created_at);
    CREATE INDEX idx_validation_runs_project ON validation_runs(project_id, started_at);
    CREATE INDEX idx_validation_reports_project ON validation_reports(project_id, created_at);
  `)
}

function createAnnotationCaseMetadata(db) {
  db.exec(`
    CREATE TABLE annotation_case_metadata (
      project_id TEXT NOT NULL,
      round_key TEXT NOT NULL,
      case_id TEXT NOT NULL,
      information_sufficient INTEGER NOT NULL CHECK (information_sufficient IN (0, 1)),
      insufficiency_reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      PRIMARY KEY (project_id, round_key, case_id),
      FOREIGN KEY (project_id, round_key) REFERENCES annotation_rounds(project_id, round_key) ON DELETE CASCADE,
      FOREIGN KEY (project_id, case_id) REFERENCES validation_cases(project_id, case_id) ON DELETE CASCADE
    );

    CREATE INDEX idx_annotation_case_metadata_case
      ON annotation_case_metadata(project_id, case_id, round_key);
  `)
}

function addRetrievalUncertaintyReason(db) {
  db.exec(`
    ALTER TABLE retrieval_judgments
      ADD COLUMN uncertainty_reason TEXT NOT NULL DEFAULT '';
  `)
}

export function initializeValidationSchema(db, { now = () => new Date().toISOString() } = {}) {
  if (!db || typeof db.exec !== 'function') throw new TypeError('A SQLite database is required')
  db.exec('PRAGMA foreign_keys = ON')
  const migrationTable = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get()
  if (!migrationTable) throw new Error('Authentication schema must be initialized before validation schema')
  const migrations = [
    { version: 2, name: 'retrieval-trace-validation', apply: createValidationTables },
    { version: 3, name: 'annotation-case-metadata', apply: createAnnotationCaseMetadata },
    { version: 4, name: 'retrieval-uncertainty-reason', apply: addRetrievalUncertaintyReason }
  ]
  const appliedVersions = []
  for (const migration of migrations) {
    const existing = db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get(migration.version)
    if (existing) continue
    db.exec('BEGIN IMMEDIATE')
    try {
      migration.apply(db)
      db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)')
        .run(migration.version, migration.name, now())
      db.exec('COMMIT')
      appliedVersions.push(migration.version)
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  return { appliedVersions }
}
