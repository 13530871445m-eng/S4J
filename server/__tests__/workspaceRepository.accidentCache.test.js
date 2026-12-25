import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'

import { createWorkspaceRepository } from '../repositories/workspaceRepository.js'

function createHarness() {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE accidents (
      external_id TEXT PRIMARY KEY,
      source_name TEXT,
      payload TEXT NOT NULL,
      imported_at TEXT NOT NULL
    );
    CREATE TABLE risk_points (
      id TEXT PRIMARY KEY,
      name TEXT,
      risk_score REAL,
      payload TEXT NOT NULL,
      created_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE analysis_cache (
      cache_key TEXT PRIMARY KEY,
      cache_type TEXT NOT NULL,
      dataset_signature TEXT NOT NULL,
      accident_id TEXT,
      payload_json TEXT NOT NULL,
      result_json TEXT NOT NULL,
      status TEXT NOT NULL,
      elapsed_ms INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `)
  let payloadReads = 0
  const prepare = db.prepare.bind(db)
  db.prepare = (sql) => {
    if (String(sql).includes('SELECT payload FROM accidents')) payloadReads += 1
    return prepare(sql)
  }
  const repository = createWorkspaceRepository({
    db,
    hashText: (value) => String(value ?? ''),
    stableStringify: (value) => JSON.stringify(value),
    invalidateAnalysisState: () => {}
  })
  return {
    db,
    repository,
    payloadReads: () => payloadReads
  }
}

describe('workspace accident cache', () => {
  it('parses the accident table once until the stored rows change', () => {
    const { db, repository, payloadReads } = createHarness()
    const firstSave = repository.saveAccidents([
      { id: 2, 事故名称: '乙案例' },
      { id: 1, 事故名称: '甲案例' }
    ])
    expect(firstSave.changed).toBe(true)

    const first = repository.getAllAccidents()
    const second = repository.getAllAccidents()
    expect(payloadReads()).toBe(1)
    expect(second).toEqual(first)
    expect(second).not.toBe(first)
    second.push({ id: 99, 事故名称: '不应进入缓存' })
    second[0].事故名称 = '浅拷贝污染测试'
    expect(repository.getAllAccidents()).toEqual(first)

    const unchanged = repository.saveAccidents([
      { id: 2, 事故名称: '乙案例' },
      { id: 1, 事故名称: '甲案例' }
    ])
    expect(unchanged.changed).toBe(false)
    expect(payloadReads()).toBe(1)

    repository.saveAccidents([{ id: 1, 事故名称: '甲案例已修订' }])
    expect(repository.getAllAccidents().map((item) => item.事故名称)).toEqual(['乙案例', '甲案例已修订'])
    expect(payloadReads()).toBe(2)

    repository.clearWorkspaceData()
    expect(repository.getAllAccidents()).toEqual([])
    expect(payloadReads()).toBe(3)
    db.close()
  })
})
