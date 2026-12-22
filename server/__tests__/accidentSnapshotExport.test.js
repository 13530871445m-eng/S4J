import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  SNAPSHOT_EXPORT_CONFIRM,
  buildSnapshotStatus,
  exportRuntimeAccidentsToSnapshot
} from '../services/workbench/accidentSnapshotExport.js'

const tempDirs = []

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true })
  }
})

describe('accident snapshot export', () => {
  it('writes the runtime payload only after explicit confirmation', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 's4j-snapshot-export-'))
    tempDirs.push(dir)
    const targetPath = path.join(dir, 'accidents.json')
    writeFileSync(targetPath, `${JSON.stringify({ count: 1, items: [{ id: 1, 事故名称: '旧快照' }] }, null, 2)}\n`, 'utf8')

    expect(() => exportRuntimeAccidentsToSnapshot({
      accidents: [{ id: 1, 事故名称: '运行库修订' }],
      targetPath,
      confirm: 'nope'
    })).toThrow(/显式确认/)

    const result = exportRuntimeAccidentsToSnapshot({
      accidents: [{ id: 1, 事故名称: '运行库修订', accimapCauses: [1, 7, 11, 18] }],
      targetPath,
      confirm: SNAPSHOT_EXPORT_CONFIRM
    })
    const saved = JSON.parse(readFileSync(targetPath, 'utf8'))
    expect(result.count).toBe(1)
    expect(result.backupPath).toBeTruthy()
    expect(saved.items[0]['事故名称']).toBe('运行库修订')
    expect(result.nextStep).toMatch(/data:sync/)
  })

  it('refuses heuristic backfill and public/data targets', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 's4j-snapshot-export-'))
    tempDirs.push(dir)
    expect(() => exportRuntimeAccidentsToSnapshot({
      accidents: [{ id: 1, _backfillSource: 'heuristic-20260729' }],
      targetPath: path.join(dir, 'accidents.json'),
      confirm: SNAPSHOT_EXPORT_CONFIRM
    })).toThrow(/启发式回填/)

    expect(() => exportRuntimeAccidentsToSnapshot({
      accidents: [{ id: 1, 事故名称: '正式记录' }],
      targetPath: path.join(dir, 'public', 'data', 'accidents.json'),
      confirm: SNAPSHOT_EXPORT_CONFIRM
    })).toThrow(/public\/data/)
  })

  it('reports payload drift between the runtime DB and official snapshot', () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 's4j-snapshot-export-'))
    tempDirs.push(dir)
    const snapshotPath = path.join(dir, 'accidents.json')
    writeFileSync(snapshotPath, `${JSON.stringify({ items: [{ id: 1, 事故名称: '旧快照' }] })}\n`, 'utf8')
    const status = buildSnapshotStatus({
      accidents: [{ id: 1, 事故名称: '运行库修订' }],
      snapshotPath
    })
    expect(status.payloadMatch).toBe(false)
    expect(status.nextStep).toMatch(/data:sync/)
  })
})
