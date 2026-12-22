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
  const repository = createWorkspaceRepository({
    db,
    hashText: (value) => String(value ?? ''),
    stableStringify: (value) => JSON.stringify(value),
    invalidateAnalysisState: () => {}
  })
  return { db, repository }
}

describe('workspace accident CRUD', () => {
  it('reads, updates and deletes a single accident payload', () => {
    const { db, repository } = createHarness()
    repository.saveAccidents([{ id: 28, 事故名称: '反应釜爆炸事故', 间接原因: '' }])
    expect(repository.getAccidentById(28)['事故名称']).toBe('反应釜爆炸事故')

    const updated = repository.updateAccident(28, { 间接原因: '联锁失效', accimapCauses: [21] })
    expect(updated['间接原因']).toBe('联锁失效')
    expect(repository.getAccidentById('28').accimapCauses).toEqual([21])

    expect(repository.deleteAccident(28)).toBe(true)
    expect(repository.getAccidentById(28)).toBeNull()
    expect(repository.deleteAccident(28)).toBe(false)
    db.close()
  })

  it('refuses to import heuristic public-snapshot backfill into the runtime database', () => {
    const { db, repository } = createHarness()
    expect(() => repository.saveAccidents([
      { id: 1, 事故名称: '回填记录', _backfillSource: 'heuristic-20260729' }
    ])).toThrow(/启发式回填/)
    expect(repository.getAllAccidents()).toEqual([])
    db.close()
  })
})
