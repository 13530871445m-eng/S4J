import { DatabaseSync } from 'node:sqlite'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'

const cacheUrl = new URL('../services/workbench/cache.js', import.meta.url)
const jobsUrl = new URL('../services/workbench/jobManager.js', import.meta.url)

function createDb() {
  const db = new DatabaseSync(':memory:')
  db.exec(`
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
  return db
}

describe('workbench cache', () => {
  it('has a dedicated cache service', () => {
    expect(existsSync(fileURLToPath(cacheUrl))).toBe(true)
  })

  it('invalidates entries when the dataset or algorithm version changes', async () => {
    expect(existsSync(fileURLToPath(cacheUrl))).toBe(true)
    if (!existsSync(fileURLToPath(cacheUrl))) return
    const { createWorkbenchCache } = await import(cacheUrl.href)
    const db = createDb()
    const cache = createWorkbenchCache({ db, now: () => new Date('2026-07-13T00:00:00.000Z') })
    const key = { cacheType: 'workbench_base_bundle', scopeKey: '28' }

    cache.set({ ...key, datasetSignature: 'dataset:a', algorithmVersion: 'workbench-2.0.0', accidentId: '28', result: { ok: true } })

    expect(cache.get({ ...key, datasetSignature: 'dataset:a', algorithmVersion: 'workbench-2.0.0' })?.result).toEqual({ ok: true })
    expect(cache.get({ ...key, datasetSignature: 'dataset:b', algorithmVersion: 'workbench-2.0.0' })).toBeNull()
    expect(cache.get({ ...key, datasetSignature: 'dataset:a', algorithmVersion: 'workbench-2.1.0' })).toBeNull()
    db.close()
  })
})

describe('workbench job manager', () => {
  it('has a dedicated job manager service', () => {
    expect(existsSync(fileURLToPath(jobsUrl))).toBe(true)
  })

  it('deduplicates the same active key and respects the concurrency limit', async () => {
    expect(existsSync(fileURLToPath(jobsUrl))).toBe(true)
    if (!existsSync(fileURLToPath(jobsUrl))) return
    const { createJobManager } = await import(jobsUrl.href)
    const manager = createJobManager({ concurrency: 1 })
    const release = []
    const task = vi.fn(() => new Promise((resolve) => release.push(resolve)))

    const first = manager.run('accident:28', task, { priority: 10 })
    const duplicate = manager.run('accident:28', task, { priority: 10 })
    const queued = manager.run('accident:29', task, { priority: 1 })

    await Promise.resolve()
    expect(task).toHaveBeenCalledTimes(1)
    expect(first).toBe(duplicate)
    expect(manager.getStatus('accident:29')).toMatchObject({ status: 'pending' })

    release.shift()({ id: 28 })
    await expect(first).resolves.toEqual({ id: 28 })
    await Promise.resolve()
    expect(task).toHaveBeenCalledTimes(2)

    release.shift()({ id: 29 })
    await expect(queued).resolves.toEqual({ id: 29 })
  })
})
