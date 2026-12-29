import { existsSync, readFileSync } from 'node:fs'

function parse(value, fallback = {}) {
  try { return JSON.parse(value) } catch { return fallback }
}

function readJsonIfExists(filePath) {
  if (!filePath || !existsSync(filePath)) return null
  return JSON.parse(readFileSync(filePath, 'utf8'))
}

export function createReviewArchiveStore(db, { now = () => new Date().toISOString() } = {}) {
  if (!db) throw new TypeError('database is required')

  function upsert(table, id, status, payload) {
    db.prepare(`INSERT INTO ${table} (id, status, payload_json, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET status = excluded.status, payload_json = excluded.payload_json, updated_at = excluded.updated_at`)
      .run(String(id), String(status || 'draft'), JSON.stringify(payload || {}), now())
  }

  function list(table) {
    return db.prepare(`SELECT id, status, payload_json, updated_at FROM ${table} ORDER BY id`).all()
      .map((row) => ({ id: row.id, status: row.status, payload: parse(row.payload_json), updatedAt: row.updated_at }))
  }

  function importGoldLabels(labelsDoc) {
    const items = Array.isArray(labelsDoc?.items) ? labelsDoc.items : []
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const item of items) upsert('gold_case_archive', item.id, item.status || 'draft', item)
      db.prepare(`INSERT INTO review_archive_meta (key, value_json, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`)
        .run('gold-case-labels', JSON.stringify(labelsDoc || { items: [] }), now())
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return items.length
  }

  function importSourceDrafts(draftsDoc) {
    const items = Array.isArray(draftsDoc?.items) ? draftsDoc.items : []
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const item of items) upsert('source_backed_archive', item.id, item.status || 'draft', item)
      db.prepare(`INSERT INTO review_archive_meta (key, value_json, updated_at) VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`)
        .run('source-backed-drafts', JSON.stringify(draftsDoc || { items: [] }), now())
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return items.length
  }

  function migrateFromJson({ goldLabelsPath, sourceDraftsPath } = {}) {
    const goldCount = db.prepare('SELECT COUNT(*) AS count FROM gold_case_archive').get().count
    const sourceCount = db.prepare('SELECT COUNT(*) AS count FROM source_backed_archive').get().count
    const imported = { gold: 0, source: 0 }
    if (!goldCount) {
      const labels = readJsonIfExists(goldLabelsPath)
      if (labels) imported.gold = importGoldLabels(labels)
    }
    if (!sourceCount) {
      const drafts = readJsonIfExists(sourceDraftsPath)
      if (drafts) imported.source = importSourceDrafts(drafts)
    }
    return imported
  }

  function exportSnapshot() {
    return {
      gold: list('gold_case_archive'),
      source: list('source_backed_archive'),
      meta: db.prepare('SELECT key, value_json FROM review_archive_meta ORDER BY key').all().map((row) => ({ key: row.key, value: parse(row.value_json) }))
    }
  }

  function importSnapshot(snapshot = {}) {
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec('DELETE FROM gold_case_archive; DELETE FROM source_backed_archive; DELETE FROM review_archive_meta;')
      for (const item of snapshot.gold || []) upsert('gold_case_archive', item.id, item.status, item.payload || item)
      for (const item of snapshot.source || []) upsert('source_backed_archive', item.id, item.status, item.payload || item)
      for (const item of snapshot.meta || []) {
        db.prepare('INSERT INTO review_archive_meta (key, value_json, updated_at) VALUES (?, ?, ?)').run(item.key, JSON.stringify(item.value || {}), now())
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return exportSnapshot()
  }

  return Object.freeze({ importGoldLabels, importSourceDrafts, migrateFromJson, exportSnapshot, importSnapshot, listGold: () => list('gold_case_archive'), listSource: () => list('source_backed_archive') })
}
