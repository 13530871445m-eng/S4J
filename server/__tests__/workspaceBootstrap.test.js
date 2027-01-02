import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'

import { seedBundledWorkspaceAccidentsIfNeeded } from '../workspaceBootstrap.js'

const tempDirs = []

function createTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's4j-workspace-bootstrap-'))
  tempDirs.push(dir)
  return dir
}

function createEmptyDb(dbPath) {
  const db = new DatabaseSync(dbPath)
  db.exec(`
    CREATE TABLE IF NOT EXISTS accidents (
      external_id TEXT PRIMARY KEY,
      source_name TEXT,
      payload TEXT NOT NULL,
      imported_at TEXT NOT NULL
    );
  `)
  return db
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('workspace bootstrap', () => {
  it('seeds bundled workspace accidents into an empty SQLite database', () => {
    const tempDir = createTempDir()
    const dbPath = path.join(tempDir, 's4j.sqlite')
    const workspacePath = path.join(tempDir, 'accidents.json')
    const payload = {
      sourceName: 'cli-seed',
      count: 2,
      importedAt: '2026-06-27T10:43:09.607Z',
      items: [
        { id: 1, 事故名称: '案例 1' },
        { id: 2, 事故名称: '案例 2' }
      ]
    }

    fs.writeFileSync(workspacePath, JSON.stringify(payload, null, 2), 'utf8')

    const db = createEmptyDb(dbPath)
    const result = seedBundledWorkspaceAccidentsIfNeeded({ db, workspacePath })
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM accidents').get()
    const row = db.prepare('SELECT source_name, imported_at FROM accidents WHERE external_id = ?').get('1')
    db.close()

    expect(result).toEqual({
      seeded: true,
      count: 2,
      sourceName: 'cli-seed'
    })
    expect(countRow.count).toBe(2)
    expect(row.source_name).toBe('cli-seed')
    expect(row.imported_at).toBe('2026-06-27T10:43:09.607Z')
  })

  it('keeps existing SQLite accidents and skips workspace reseeding', () => {
    const tempDir = createTempDir()
    const dbPath = path.join(tempDir, 's4j.sqlite')
    const workspacePath = path.join(tempDir, 'accidents.json')
    const payload = {
      sourceName: 'cli-seed',
      count: 2,
      importedAt: '2026-06-27T10:43:09.607Z',
      items: [
        { id: 1, 事故名称: '案例 1' },
        { id: 2, 事故名称: '案例 2' }
      ]
    }

    fs.writeFileSync(workspacePath, JSON.stringify(payload, null, 2), 'utf8')

    const db = createEmptyDb(dbPath)
    db.prepare(`
      INSERT INTO accidents (external_id, source_name, payload, imported_at)
      VALUES (?, ?, ?, ?)
    `).run('existing', 'manual-import', JSON.stringify({ id: 'existing' }), '2026-07-04T00:00:00.000Z')

    const result = seedBundledWorkspaceAccidentsIfNeeded({ db, workspacePath })
    const countRow = db.prepare('SELECT COUNT(*) AS count FROM accidents').get()
    db.close()

    expect(result).toEqual({
      seeded: false,
      count: 1,
      sourceName: null
    })
    expect(countRow.count).toBe(1)
  })

  it('refuses to seed heuristic public-snapshot backfill into an empty database', () => {
    const tempDir = createTempDir()
    const dbPath = path.join(tempDir, 's4j.sqlite')
    const workspacePath = path.join(tempDir, 'accidents.json')
    fs.writeFileSync(workspacePath, JSON.stringify({
      sourceName: 'public-heuristic',
      items: [{ id: 1, 事故名称: '回填记录', _backfillSource: 'heuristic-20260729' }]
    }), 'utf8')

    const db = createEmptyDb(dbPath)
    expect(() => seedBundledWorkspaceAccidentsIfNeeded({ db, workspacePath })).toThrow(/启发式回填/)
    expect(db.prepare('SELECT COUNT(*) AS count FROM accidents').get().count).toBe(0)
    db.close()
  })

  it('refuses to seed synthetic demo records from a formal workspace snapshot', () => {
    const tempDir = createTempDir()
    const dbPath = path.join(tempDir, 's4j.sqlite')
    const workspacePath = path.join(tempDir, 'accidents.json')
    fs.writeFileSync(workspacePath, JSON.stringify({
      sourceName: 'synthetic-demo-showcase-v1',
      items: [{ id: 9001, 事故名称: '【合成演示】示例记录', 是否合成演示: true, 数据属性: '合成演示数据（全部内容虚构，非真实事故）' }]
    }), 'utf8')

    const db = createEmptyDb(dbPath)
    expect(() => seedBundledWorkspaceAccidentsIfNeeded({ db, workspacePath })).toThrow(/合成演示/)
    expect(db.prepare('SELECT COUNT(*) AS count FROM accidents').get().count).toBe(0)
    db.close()
  })
})
