export function initializeAccidentCurationSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accident_measures (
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

    CREATE INDEX IF NOT EXISTS idx_accident_measures_accident
      ON accident_measures (accident_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS analysis_sessions (
      id TEXT PRIMARY KEY,
      accident_id TEXT NOT NULL,
      method TEXT NOT NULL,
      hypothesis TEXT,
      evidence_json TEXT,
      conclusion TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_analysis_sessions_accident
      ON analysis_sessions (accident_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS accident_five_why (
      accident_id TEXT PRIMARY KEY,
      steps_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `)
  const columns = db.prepare('PRAGMA table_info(accident_measures)').all().map((row) => row.name)
  if (columns.includes('source_domain')) {
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_accident_measures_source
        ON accident_measures (source_domain, status, updated_at DESC);
    `)
  }
}

export const MEASURE_TYPES = Object.freeze([
  '工程技术',
  '管理',
  '培训',
  '个体防护',
  '应急'
])

export const MEASURE_STATUSES = Object.freeze([
  '待办',
  '整改中',
  '已验证',
  '已闭环'
])
