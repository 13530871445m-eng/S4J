import { existsSync, readFileSync } from 'node:fs'
import { assertNoHeuristicBackfill } from '../shared/services/heuristicBackfill.js'
import { assertNoSyntheticDemoRecords } from '../shared/services/syntheticDemo.js'

function normalizeWorkspaceItems(payload) {
  if (Array.isArray(payload)) {
    return payload
  }

  if (Array.isArray(payload?.items)) {
    return payload.items
  }

  return []
}

export function readBundledWorkspaceAccidents(workspacePath) {
  if (!workspacePath || !existsSync(workspacePath)) {
    return null
  }

  const payload = JSON.parse(readFileSync(workspacePath, 'utf8'))
  const items = normalizeWorkspaceItems(payload)

  if (items.length === 0) {
    return null
  }

  return {
    sourceName: typeof payload?.sourceName === 'string' && payload.sourceName.trim()
      ? payload.sourceName.trim()
      : 'bundled-workspace',
    importedAt: typeof payload?.importedAt === 'string' && payload.importedAt.trim()
      ? payload.importedAt.trim()
      : new Date().toISOString(),
    items
  }
}

export function seedBundledWorkspaceAccidentsIfNeeded({ db, workspacePath }) {
  if (!db) {
    throw new Error('db is required')
  }

  const existing = db.prepare('SELECT COUNT(*) AS count FROM accidents').get()
  const existingCount = Number(existing?.count || 0)
  if (existingCount > 0) {
    return {
      seeded: false,
      count: existingCount,
      sourceName: null
    }
  }

  const snapshot = readBundledWorkspaceAccidents(workspacePath)
  if (!snapshot) {
    return {
      seeded: false,
      count: 0,
      sourceName: null
    }
  }

  assertNoHeuristicBackfill(snapshot.items, '正式事故快照')
  assertNoSyntheticDemoRecords(snapshot.items, '正式事故快照')

  db.exec('BEGIN')
  try {
    const stmt = db.prepare(`
      INSERT INTO accidents (external_id, source_name, payload, imported_at)
      VALUES (?, ?, ?, ?)
    `)

    snapshot.items.forEach((accident, index) => {
      const externalId = String(accident?.id ?? index + 1)
      stmt.run(externalId, snapshot.sourceName, JSON.stringify(accident), snapshot.importedAt)
    })

    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  return {
    seeded: true,
    count: snapshot.items.length,
    sourceName: snapshot.sourceName
  }
}
