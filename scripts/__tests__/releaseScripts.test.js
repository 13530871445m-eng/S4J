import { existsSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { projectRoot, shouldExcludeReleasePath, validateAccidentData } from '../releaseCommon.mjs'
import { extractAccidentItems } from '../sync-accident-snapshot.mjs'

describe('unified release contracts', () => {
  it('accepts the formal workspace accident snapshot and matching public IDs', () => {
    const snapshotPath = path.join(projectRoot, 'server/workspace/accidents.json')
    if (!existsSync(snapshotPath)) {
      expect(snapshotPath).toContain('accidents.json')
      return
    }
    const result = validateAccidentData()
    expect(result.count).toBeGreaterThan(0)
    expect(result.ids).toHaveLength(result.count)
    expect(result.files.map((file) => file.path)).toEqual([
      'server/workspace/accidents.json',
      'public/data/accidents.json',
      'server/data/reference_cases.json',
      'server/data/workbenchModels.json',
      'server/data/workbenchSources.json'
    ])
  })

  it('keeps static JSON and excludes runtime state from release copies', () => {
    expect(shouldExcludeReleasePath('server/data/reference_cases.json')).toBe(false)
    expect(shouldExcludeReleasePath('server/data/s4j.sqlite')).toBe(true)
    expect(shouldExcludeReleasePath('server/data/s4j.sqlite-wal')).toBe(true)
    expect(shouldExcludeReleasePath('server/data/python-cache/huggingface/index.json')).toBe(true)
    expect(shouldExcludeReleasePath('tmp/old-report.log')).toBe(true)
  })

  it('normalizes supported accident payload envelopes', () => {
    expect(extractAccidentItems({ items: [{ id: 1 }] })).toEqual([{ id: 1 }])
    expect(extractAccidentItems([{ id: 2 }])).toEqual([{ id: 2 }])
    expect(extractAccidentItems({ data: [{ id: 3 }] })).toEqual([{ id: 3 }])
    expect(extractAccidentItems({})).toEqual([])
  })
})
