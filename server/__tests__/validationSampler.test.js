import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'

import { initializeAuthSchema } from '../auth/schema.js'
import { buildDuplicateGroup, selectValidationCases } from '../validation/sampler.js'

const temporaryDirectories = []

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

function fixture(count = 160) {
  const types = [
    ['爆炸', 60],
    ['火灾', 45],
    ['释放/泄漏', 35],
    ['中毒窒息', 20]
  ]
  const accidents = []
  let id = 1
  for (const [type, size] of types) {
    for (let index = 0; index < size && accidents.length < count; index += 1) {
      const difficult = id <= 32
      accidents.push({
        id,
        时间: `20${String(10 + (id % 15)).padStart(2, '0')}.01.${String((id % 28) + 1).padStart(2, '0')}`,
        事故名称: `${type}事故-${id}`,
        涉事单位: `企业-${id}`,
        事故类型: difficult && id % 5 === 0 ? `${type}/次生火灾` : type,
        工艺设备: difficult ? '' : `设备-${id % 12}`,
        直接原因: difficult && id % 2 === 0 ? '' : `直接原因-${id}`,
        间接原因: difficult && id % 3 === 0 ? '' : `管理原因-${id}`,
        死亡人数: difficult && id % 4 === 0 ? 1 : 0,
        受伤人数: difficult && id % 4 === 0 ? 2 : 0,
        经济损失: difficult && id % 7 === 0 ? '100万' : ''
      })
      id += 1
    }
  }
  return accidents
}

describe('deterministic validation sampler', () => {
  it('selects exactly 120 unique cases with fixed difficulty and partition counts', () => {
    const accidents = fixture()
    accidents.push({ ...accidents[5], id: 999 })
    const result = selectValidationCases(accidents, { datasetSignature: 'dataset:test' })

    expect(result.cases).toHaveLength(120)
    expect(new Set(result.cases.map((item) => item.accidentId)).size).toBe(120)
    expect(new Set(result.cases.map((item) => item.duplicateGroup)).size).toBe(120)
    expect(result.cases.filter((item) => item.difficulty === 'difficult')).toHaveLength(24)
    expect(result.cases.filter((item) => item.partition === 'calibration')).toHaveLength(40)
    expect(result.cases.filter((item) => item.partition === 'test')).toHaveLength(80)
    expect(result.manifest).toMatchObject({
      seed: 20260713,
      total: 120,
      difficult: 24,
      regular: 96,
      calibration: 40,
      test: 80,
      datasetSignature: 'dataset:test',
      selectionHash: expect.stringMatching(/^[a-f0-9]{64}$/)
    })
  })

  it('is stable when input order changes and keeps major accident types represented', () => {
    const accidents = fixture()
    const first = selectValidationCases(accidents, { seed: 20260713, datasetSignature: 'dataset:test' })
    const second = selectValidationCases([...accidents].reverse(), { seed: 20260713, datasetSignature: 'dataset:test' })

    expect(second.cases).toEqual(first.cases)
    expect(second.manifest).toEqual(first.manifest)
    const counts = first.cases.reduce((map, item) => map.set(item.accidentType, (map.get(item.accidentType) || 0) + 1), new Map())
    for (const type of ['爆炸', '火灾', '释放/泄漏', '中毒窒息']) {
      expect(counts.get(type) || 0).toBeGreaterThanOrEqual(8)
    }
  })

  it('records scored difficult-case reasons and stable duplicate keys', () => {
    const accidents = fixture()
    const result = selectValidationCases(accidents)
    const difficult = result.cases.find((item) => item.difficulty === 'difficult')
    expect(difficult.difficultyScore).toBeGreaterThan(0)
    expect(difficult.difficultyReasons.length).toBeGreaterThan(0)
    expect(buildDuplicateGroup({ 事故名称: ' A 事故！', 时间: '2026-01-01', 涉事单位: '甲公司' }))
      .toBe(buildDuplicateGroup({ 事故名称: 'a事故', 时间: '2026 01 01', 涉事单位: '甲 公司' }))
  })

  it('fails explicitly when fewer than 120 unique accidents or 24 difficult cases exist', () => {
    expect(() => selectValidationCases(fixture(119))).toThrow(/120/)
    const easy = fixture().map((item) => ({
      ...item,
      事故类型: String(item.事故类型).split('/')[0],
      工艺设备: '反应器',
      直接原因: '阀门失效',
      间接原因: '检维修制度执行不到位',
      死亡人数: 0,
      受伤人数: 0,
      经济损失: ''
    }))
    expect(() => selectValidationCases(easy)).toThrow(/困难案例/)
  })

  it('creates a draft project and immutable selection manifest without overwriting an existing id', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 's4j-validation-sampler-'))
    temporaryDirectories.push(directory)
    const databasePath = path.join(directory, 'validation.sqlite')
    const outputRoot = path.join(directory, 'datasets')
    const db = new DatabaseSync(databasePath)
    initializeAuthSchema(db)
    db.exec(`
      CREATE TABLE accidents (
        external_id TEXT PRIMARY KEY,
        source_name TEXT,
        payload TEXT NOT NULL,
        imported_at TEXT NOT NULL
      )
    `)
    const insert = db.prepare('INSERT INTO accidents (external_id, source_name, payload, imported_at) VALUES (?, ?, ?, ?)')
    for (const accident of fixture()) insert.run(String(accident.id), 'fixture', JSON.stringify(accident), '2026-07-13T00:00:00.000Z')
    db.close()

    const script = path.resolve('scripts/create-validation-project.mjs')
    const args = [script, '--project-id', 'fixture-project', '--seed', '20260713']
    const env = { ...process.env, S4J_DB_PATH: databasePath, S4J_VALIDATION_DATASET_ROOT: outputRoot }
    const first = spawnSync(process.execPath, args, { encoding: 'utf8', env })
    expect(first.status, first.stderr).toBe(0)

    const verify = new DatabaseSync(databasePath)
    expect(verify.prepare("SELECT status FROM validation_projects WHERE id='fixture-project'").get().status).toBe('draft')
    expect(verify.prepare("SELECT COUNT(*) count FROM validation_cases WHERE project_id='fixture-project'").get().count).toBe(120)
    verify.close()
    const manifestPath = path.join(outputRoot, 'fixture-project', 'selection-manifest.json')
    expect(existsSync(manifestPath)).toBe(true)
    expect(JSON.parse(readFileSync(manifestPath, 'utf8'))).toMatchObject({
      projectId: 'fixture-project',
      selectionHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      selectedCaseIds: expect.any(Array)
    })

    const duplicate = spawnSync(process.execPath, args, { encoding: 'utf8', env })
    expect(duplicate.status).not.toBe(0)
    const nextVersion = spawnSync(process.execPath, [...args, '--new-version'], { encoding: 'utf8', env })
    expect(nextVersion.status, nextVersion.stderr).toBe(0)
  })
})
