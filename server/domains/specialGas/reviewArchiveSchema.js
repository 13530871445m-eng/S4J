export const REVIEW_ARCHIVE_SCHEMA_VERSION = 9
const MIGRATION_NAME = 'gold-source-archive-sqlite-v1'

export function initializeReviewArchiveSchema(db, { now = () => new Date().toISOString() } = {}) {
  if (!db || typeof db.exec !== 'function') throw new TypeError('A SQLite database is required')
  const migrationTable = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get()
  if (!migrationTable) throw new Error('Authentication schema must be initialized before review archive schema')
  if (db.prepare('SELECT version FROM schema_migrations WHERE version = ?').get(REVIEW_ARCHIVE_SCHEMA_VERSION)) return { appliedVersions: [] }
  db.exec('BEGIN IMMEDIATE')
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS gold_case_archive (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS source_backed_archive (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS review_archive_meta (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `)
    db.prepare('INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)').run(REVIEW_ARCHIVE_SCHEMA_VERSION, MIGRATION_NAME, now())
    db.exec('COMMIT')
    return { appliedVersions: [REVIEW_ARCHIVE_SCHEMA_VERSION] }
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
