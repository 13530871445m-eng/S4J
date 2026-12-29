import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  compareAccidentSnapshotPayloads,
  projectRoot,
  shouldExcludeReleasePath,
  validateAccidentData
} from '../releaseCommon.mjs'
import { extractAccidentItems, syncAccidentSnapshot } from '../sync-accident-snapshot.mjs'

const tempDirs = []

function writeJson(filePath, payload) {
  mkdirSync(path.dirname(filePath), { recursive: true })
  writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true })
  }
})

describe('unified release contracts', () => {
  it('checks live snapshot IDs and requires payload equality when both copies exist', () => {
    const snapshotPath = path.join(projectRoot, 'server/workspace/accidents.json')
    const publicPath = path.join(projectRoot, 'public/data/accidents.json')
    if (!existsSync(snapshotPath) || !existsSync(publicPath)) {
      expect(snapshotPath).toContain('accidents.json')
      return
    }

    const workspaceItems = extractAccidentItems(JSON.parse(readFileSync(snapshotPath, 'utf8')))
    const publicItems = extractAccidentItems(JSON.parse(readFileSync(publicPath, 'utf8')))
    expect(workspaceItems.map((item) => String(item.id)).sort()).toEqual(
      publicItems.map((item) => String(item.id)).sort()
    )

    try {
      const result = validateAccidentData()
      expect(result.count).toBeGreaterThan(0)
      expect(result.ids).toHaveLength(result.count)
      expect(result.payloadHash).toMatch(/^[a-f0-9]{64}$/)
      expect(result.files.map((file) => file.path)).toEqual([
        'server/workspace/accidents.json',
        'public/data/accidents.json',
        'server/data/reference_cases.json',
        'server/data/workbenchModels.json',
        'server/data/workbenchSources.json'
      ])
    } catch (error) {
      expect(String(error.message)).toMatch(/payloads differ|heuristic backfill/)
    }
  })

  it('rejects public snapshots whose payload drifted even when IDs still match', () => {
    expect(() => compareAccidentSnapshotPayloads(
      [{ id: 1, 事故名称: '正式记录', accimapCauses: [1] }],
      [{ id: 1, 事故名称: '正式记录', accimapCauses: [1], _backfillSource: 'heuristic-20260729' }]
    )).toThrow(/heuristic backfill|payloads differ/)
  })

  it('keeps static JSON and excludes runtime state from release copies', () => {
    expect(shouldExcludeReleasePath('server/data/reference_cases.json')).toBe(false)
    expect(shouldExcludeReleasePath('server/data/s4j.sqlite')).toBe(true)
    expect(shouldExcludeReleasePath('server/data/s4j.sqlite-wal')).toBe(true)
    expect(shouldExcludeReleasePath('server/data/python-cache/huggingface/index.json')).toBe(true)
    expect(shouldExcludeReleasePath('tmp/old-report.log')).toBe(true)
    expect(shouldExcludeReleasePath('server/workspace/gold-case-review/case.json')).toBe(true)
    expect(shouldExcludeReleasePath('server/workspace/source-backed-review/note.json')).toBe(true)
    expect(shouldExcludeReleasePath('server/domains/specialGas/telemetry/adapters/opcua.js')).toBe(true)
    expect(shouldExcludeReleasePath('security/master.key.dpapi')).toBe(true)
    expect(shouldExcludeReleasePath('server/__tests__/agentOrchestrator.test.js')).toBe(true)
  })

  it('normalizes supported accident payload envelopes', () => {
    expect(extractAccidentItems({ items: [{ id: 1 }] })).toEqual([{ id: 1 }])
    expect(extractAccidentItems([{ id: 2 }])).toEqual([{ id: 2 }])
    expect(extractAccidentItems({ data: [{ id: 3 }] })).toEqual([{ id: 3 }])
    expect(extractAccidentItems({})).toEqual([])
  })

  it('syncs the official snapshot to public data without reading public backfill as source', () => {
    const rootDir = mkdtempSync(path.join(os.tmpdir(), 's4j-sync-'))
    tempDirs.push(rootDir)
    writeJson(path.join(rootDir, 'server/workspace/accidents.json'), {
      count: 1,
      items: [{ id: 1, 事故名称: '正式记录', 事故类型: '泄漏', 事故等级: '一般事故', accimapCauses: [] }]
    })
    writeJson(path.join(rootDir, 'public/data/accidents.json'), [
      { id: 1, 事故名称: '正式记录', 事故类型: '泄漏', 事故等级: '一般事故', accimapCauses: [29], _backfillSource: 'heuristic-20260729' }
    ])

    const result = syncAccidentSnapshot(rootDir)
    const publicItems = extractAccidentItems(JSON.parse(readFileSync(path.join(rootDir, 'public/data/accidents.json'), 'utf8')))
    expect(result.publicHeuristicBackfillCount).toBe(1)
    expect(publicItems[0]._backfillSource).toBeUndefined()
    expect(publicItems[0].accimapCauses).toEqual([])
  })
})
