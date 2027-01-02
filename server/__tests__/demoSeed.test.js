import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'

import {
  assertDemoDatabasePath,
  clearDemoDatabase,
  inspectDemoDatabase,
  projectRoot,
  resolveDemoDbPath,
  resolveDemoSnapshotPath,
  seedDemoDatabase
} from '../../scripts/demo/seedDemoDatabase.mjs'
import {
  DEMO_ACCIDENTS,
  DEMO_FIVE_WHY,
  DEMO_MEASURES,
  DEMO_RECORD_COUNT,
  DEMO_SESSIONS,
  DEMO_SOURCE_NAME
} from '../../scripts/demo/demoDataset.mjs'
import {
  assertDemoDatabaseReady,
  buildDemoEnv,
  resolveDemoRuntimePaths
} from '../../scripts/demo-start.mjs'
import {
  countAccimapLayers,
  hasCompleteAccimapCoverage
} from '../../shared/services/accimapCoverage.js'
import { classifyAccidentCategory, mapToAccidentGrade } from '../../shared/config/gb6441Categories.js'
import {
  computeAccimapBnInference,
  findSimilarAccimapCases
} from '../../shared/services/accimapInference.js'
import {
  SNAPSHOT_EXPORT_CONFIRM,
  exportRuntimeAccidentsToSnapshot
} from '../services/workbench/accidentSnapshotExport.js'
import {
  buildInvestigationReportModel,
  createInvestigationReportDocx,
  createInvestigationReportPdf
} from '../services/workbench/investigationReport.js'
import { syncAccidentSnapshot } from '../../scripts/sync-accident-snapshot.mjs'

const tempDirs = []

function createTempDir(prefix = 's4j-demo-seed-') {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function expectedCounts() {
  return {
    accidents: DEMO_ACCIDENTS.length,
    measures: DEMO_MEASURES.length,
    sessions: DEMO_SESSIONS.length,
    fiveWhy: DEMO_FIVE_WHY.length
  }
}

function readAllRows(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true })
  try {
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name))
    const query = (table, sql) => (tables.has(table) ? db.prepare(sql).all() : [])
    return {
      accidents: query('accidents', 'SELECT external_id, source_name, payload, imported_at FROM accidents ORDER BY external_id'),
      measures: query('accident_measures', 'SELECT * FROM accident_measures ORDER BY id'),
      sessions: query('analysis_sessions', 'SELECT * FROM analysis_sessions ORDER BY id'),
      fiveWhy: query('accident_five_why', 'SELECT * FROM accident_five_why ORDER BY accident_id')
    }
  } finally {
    db.close()
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true })
  }
})

describe('synthetic demo dataset', () => {
  const requiredFields = [
    '事故名称', '涉事单位', '省份', '事故类型', '化工工艺', '是否为危险化学品', '事故等级',
    '时间', '年', '月', '日', '死亡人数', '受伤人数', '经济损失', '单元操作', '工艺设备', '工艺操作',
    '运营阶段', '行业', '直接原因', '间接原因', '所在车间', '所在班组',
    '事故发生可能性L', '暴露频率E', '后果严重性C',
    '工程技术措施', '管理措施', '培训教育措施', '个体防护措施', '应急处置措施',
    '车间级责任人', '班组级责任人', '数据属性', '是否合成演示'
  ]

  it('contains 12-20 clearly marked fictional records with complete fields and full workflow data', () => {
    expect(DEMO_ACCIDENTS).toHaveLength(DEMO_RECORD_COUNT)
    expect(DEMO_ACCIDENTS.length).toBeGreaterThanOrEqual(12)
    expect(DEMO_ACCIDENTS.length).toBeLessThanOrEqual(20)
    expect(new Set(DEMO_ACCIDENTS.map((item) => item.id)).size).toBe(DEMO_ACCIDENTS.length)

    for (const accident of DEMO_ACCIDENTS) {
      for (const field of requiredFields) {
        expect(accident[field], `${accident.id} 缺字段 ${field}`).not.toBeUndefined()
        expect(accident[field], `${accident.id} 字段 ${field} 为空`).not.toBe('')
      }
      expect(accident.是否合成演示).toBe(true)
      expect(accident.数据属性).toContain('合成演示')
      expect(accident.事故名称).toMatch(/^【合成演示】/)
      expect(accident.涉事单位).toMatch(/（虚构）$/)
      expect(accident.省份).toBe('虚构省')
      expect(accident.网址).toBe('')
      expect(accident.accimapCauses.length).toBeGreaterThan(0)
      expect(accident.事故发生可能性L).toBeGreaterThan(0)
      expect(accident.暴露频率E).toBeGreaterThan(0)
      expect(accident.后果严重性C).toBeGreaterThan(0)
      expect(accident.事故等级).toBe(mapToAccidentGrade(accident.死亡人数).label)
      expect(classifyAccidentCategory(accident).label).not.toBe('其他')
    }
  })

  it('reaches at least four AcciMap layers on 3+ records and covers multiple GB 6441 categories', () => {
    const complete = DEMO_ACCIDENTS.filter((item) => hasCompleteAccimapCoverage(item))
    expect(complete.length).toBeGreaterThanOrEqual(3)
    expect(complete.length).toBe(10)
    expect(Math.max(...DEMO_ACCIDENTS.map((item) => countAccimapLayers(item)))).toBe(6)
    const categories = new Set(DEMO_ACCIDENTS.map((item) => classifyAccidentCategory(item).label))
    expect(categories.size).toBeGreaterThanOrEqual(8)
    expect(categories.has('其他')).toBe(false)
  })

  it('provides measures in every status, 5-Why steps and analysis sessions', () => {
    const statuses = new Set(DEMO_MEASURES.map((item) => item.status))
    expect(statuses).toEqual(new Set(['待办', '整改中', '已验证', '已闭环']))
    const closed = DEMO_MEASURES.filter((item) => item.status === '已闭环')
    expect(closed.length).toBeGreaterThan(0)
    for (const measure of closed) {
      expect(measure.verifyMethod.trim()).not.toBe('')
      expect(measure.closedAt).toBeTruthy()
    }
    expect(DEMO_FIVE_WHY.length).toBeGreaterThanOrEqual(3)
    for (const entry of DEMO_FIVE_WHY) {
      expect(entry.steps).toHaveLength(5)
      expect(entry.steps.every((step) => step.question && step.answer)).toBe(true)
    }
    expect(DEMO_SESSIONS.length).toBeGreaterThanOrEqual(3)
    expect(DEMO_SESSIONS.every((item) => item.method && item.conclusion)).toBe(true)
  })

  it('produces an AcciMap similarity gradient and usable BN posterior on synthetic records', () => {
    const accident9001 = DEMO_ACCIDENTS.find((item) => item.id === 9001)
    const matches = findSimilarAccimapCases({
      accident: accident9001,
      allAccidents: DEMO_ACCIDENTS,
      limit: 5
    })
    expect(matches).toHaveLength(5)
    const scores = matches.map((item) => item.similarityScore)
    expect(scores).toEqual([...scores].sort((left, right) => right - left))
    expect(new Set(scores).size).toBeGreaterThanOrEqual(3)
    expect(matches.slice(0, 2).map((item) => item.accidentId)).toContain(9002)
    expect(matches[3].accidentId).not.toBe(9002)

    const inference = computeAccimapBnInference({
      accident: accident9001,
      allAccidents: DEMO_ACCIDENTS
    })
    expect(inference.accidentProbability).toBeGreaterThan(0)
    expect(inference.accidentProbability).toBeLessThanOrEqual(1)
    expect(inference.levelPosteriors.length).toBeGreaterThan(0)
    expect(inference.nodePosteriors.length).toBeGreaterThan(0)
  })

  it('builds six-section investigation reports in DOCX and PDF from demo records', async () => {
    const accident = DEMO_ACCIDENTS.find((item) => item.id === 9001)
    const measures = DEMO_MEASURES.filter((item) => item.accidentId === String(accident.id))
    const fiveWhy = { steps: DEMO_FIVE_WHY.find((item) => item.accidentId === String(accident.id)).steps }
    const sessions = DEMO_SESSIONS.filter((item) => item.accidentId === String(accident.id))
    const model = buildInvestigationReportModel({ accident, measures, fiveWhy, sessions })
    expect(model.sections.map((section) => section.heading)).toEqual([
      '一、事故经过', '二、原因分析', '三、性质认定', '四、责任划分', '五、处理建议', '六、防范措施', '适用限制'
    ])
    expect(model.sections[1].paragraphs.join('\n')).toContain('5-Why 追问')
    expect(model.sections[5].paragraphs.join('\n')).toContain('整改跟踪')

    const docx = await createInvestigationReportDocx({ accident, measures, fiveWhy, sessions })
    expect(Buffer.isBuffer(docx) || docx instanceof Uint8Array).toBe(true)
    expect(docx.byteLength).toBeGreaterThan(1000)

    const pdf = await createInvestigationReportPdf({ accident, measures, fiveWhy, sessions })
    expect(Buffer.isBuffer(pdf)).toBe(true)
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF')
    expect(pdf.byteLength).toBeGreaterThan(1000)
  })
})

describe('demo database seeding and isolation', () => {
  it('seeds a fresh independent database and is idempotent on repeated runs', () => {
    const dir = createTempDir()
    const dbPath = path.join(dir, 'demo.sqlite')
    const first = seedDemoDatabase({ dbPath })
    expect(first.seeded).toBe(true)
    expect(first.alreadySeeded).toBe(false)
    expect(first.sourceName).toBe(DEMO_SOURCE_NAME)
    expect(first.counts).toEqual(expectedCounts())
    expect(first.distinctMeasuresByStatus).toEqual({ 已闭环: 4, 整改中: 6, 已验证: 4, 待办: 18 })

    const before = readAllRows(dbPath)
    expect(before.accidents).toHaveLength(16)
    expect(before.accidents.every((row) => row.source_name === DEMO_SOURCE_NAME)).toBe(true)
    expect(before.accidents.every((row) => JSON.parse(row.payload).是否合成演示 === true)).toBe(true)
    expect(before.fiveWhy.find((row) => row.accident_id === '9001').steps_json).toContain('为什么发生')

    const second = seedDemoDatabase({ dbPath })
    expect(second.seeded).toBe(false)
    expect(second.alreadySeeded).toBe(true)
    expect(second.counts).toEqual(expectedCounts())
    expect(readAllRows(dbPath)).toEqual(before)
  })

  it('refuses to overwrite a non-empty non-demo database without modifying it', () => {
    const dir = createTempDir()
    const dbPath = path.join(dir, 'formal.sqlite')
    const db = new DatabaseSync(dbPath)
    db.exec(`
      CREATE TABLE accidents (
        external_id TEXT PRIMARY KEY,
        source_name TEXT,
        payload TEXT NOT NULL,
        imported_at TEXT NOT NULL
      );
    `)
    db.prepare('INSERT INTO accidents (external_id, source_name, payload, imported_at) VALUES (?, ?, ?, ?)')
      .run('formal-1', 'formal-snapshot', JSON.stringify({ id: 'formal-1', 事故名称: '正式运行库记录' }), '2026-01-01T00:00:00.000Z')
    db.close()

    expect(() => seedDemoDatabase({ dbPath })).toThrow(/已有数据，拒绝覆盖/)
    try {
      seedDemoDatabase({ dbPath })
    } catch (error) {
      expect(error.code).toBe('DEMO_TARGET_NOT_EMPTY')
    }
    const after = readAllRows(dbPath)
    expect(after.accidents).toHaveLength(1)
    expect(after.accidents[0].source_name).toBe('formal-snapshot')
  })

  it('refuses to overwrite a demo database after manual edits and asks to clear it first', () => {
    const dir = createTempDir()
    const dbPath = path.join(dir, 'demo.sqlite')
    seedDemoDatabase({ dbPath })
    const db = new DatabaseSync(dbPath)
    const row = db.prepare('SELECT payload FROM accidents WHERE external_id = ?').get('9001')
    const edited = { ...JSON.parse(row.payload), 直接原因: '人工修改后的演示描述' }
    db.prepare('UPDATE accidents SET payload = ? WHERE external_id = ?').run(JSON.stringify(edited), '9001')
    db.close()

    try {
      seedDemoDatabase({ dbPath })
      throw new Error('expected seed to fail')
    } catch (error) {
      expect(error.code).toBe('DEMO_TARGET_MODIFIED')
      expect(error.message).toMatch(/demo:clear/)
    }
    const after = readAllRows(dbPath)
    expect(JSON.parse(after.accidents.find((item) => item.external_id === '9001').payload).直接原因).toBe('人工修改后的演示描述')
  })

  it('protects the formal runtime database, snapshot directories and non-sqlite paths', () => {
    const runtimeDb = path.join(projectRoot, 'server', 'data', 's4j.sqlite')
    expect(() => assertDemoDatabasePath(runtimeDb)).toThrow(/正式运行库/)
    expect(() => assertDemoDatabasePath(path.join(projectRoot, 'server', 'workspace', 'accidents.json'))).toThrow(/受保护|正式快照/)
    expect(() => assertDemoDatabasePath(path.join(projectRoot, 'public', 'data', 'demo.sqlite'))).toThrow(/事故快照|公开数据|正式快照|public\/data/)
    const dir = createTempDir()
    expect(() => assertDemoDatabasePath(path.join(dir, 's4j.sqlite'))).toThrow(/正式运行库/)
    expect(() => assertDemoDatabasePath(path.join(dir, 'demo.txt'))).toThrow(/扩展名/)
    expect(() => seedDemoDatabase({ dbPath: runtimeDb })).toThrow()
    expect(() => seedDemoDatabase({ dbPath: path.join(dir, 's4j.sqlite') })).toThrow()
  })

  it('clears only synthetic demo databases and removes demo db sidecar files', () => {
    const dir = createTempDir()
    const dbPath = path.join(dir, 'demo.sqlite')
    seedDemoDatabase({ dbPath })
    writeFileSync(`${dbPath}-example-sidecar`, 'x', 'utf8')
    const cleared = clearDemoDatabase({ dbPath })
    expect(cleared.cleared).toBe(true)
    expect(existsSync(dbPath)).toBe(false)

    seedDemoDatabase({ dbPath })
    const db = new DatabaseSync(dbPath)
    db.prepare('UPDATE accidents SET payload = ? WHERE external_id = ?')
      .run(JSON.stringify({ ...DEMO_ACCIDENTS[0], 直接原因: '人工编辑' }), '9001')
    db.close()
    expect(clearDemoDatabase({ dbPath }).cleared).toBe(true)
    expect(existsSync(dbPath)).toBe(false)

    const formalPath = path.join(dir, 'formal.sqlite')
    const formalDb = new DatabaseSync(formalPath)
    formalDb.exec('CREATE TABLE accidents (external_id TEXT PRIMARY KEY, source_name TEXT, payload TEXT NOT NULL, imported_at TEXT NOT NULL)')
    formalDb.prepare('INSERT INTO accidents VALUES (?, ?, ?, ?)')
      .run('f1', 'formal', JSON.stringify({ id: 'f1', 事故名称: '正式记录' }), '2026-01-01T00:00:00.000Z')
    formalDb.close()
    expect(() => clearDemoDatabase({ dbPath: formalPath })).toThrow(/不是纯合成演示库/)
    expect(existsSync(formalPath)).toBe(true)
  })

  it('inspects seeded state as pure-demo and exposes a safe demo runtime environment', () => {
    const dir = createTempDir()
    const dbPath = path.join(dir, 'demo.sqlite')
    seedDemoDatabase({ dbPath })
    const db = new DatabaseSync(dbPath, { readOnly: true })
    expect(inspectDemoDatabase(db).state).toBe('pure-demo')
    db.close()

    const env = buildDemoEnv({ S4J_DB_PATH: '/should/not/be-used', S4J_LOCAL_MODE: 'false' })
    expect(env.S4J_LOCAL_MODE).toBe('true')
    expect(env.S4J_DB_PATH).toBe(resolveDemoDbPath())
    expect(env.S4J_WORKSPACE_SNAPSHOT_PATH).toBe(resolveDemoSnapshotPath())
    expect(env.S4J_DB_PATH.endsWith(path.join('server', 'data', 'demo.sqlite'))).toBe(true)
    expect(env.S4J_WORKSPACE_SNAPSHOT_PATH.endsWith(path.join('server', 'data', 'demo-workspace', 'accidents.json'))).toBe(true)
    expect(env.S4J_WORKSPACE_SNAPSHOT_PATH).not.toBe(path.join(projectRoot, 'server', 'workspace', 'accidents.json'))
    expect(env.S4J_DATA_DIR).toBe(path.join(projectRoot, 'server', 'data', 'demo-runtime'))
    expect(env.S4J_DATA_DIR).not.toBe(path.join(projectRoot, 'server', 'data'))
    for (const key of ['S4J_GOLD_CASE_QUEUE_PATH', 'S4J_GOLD_CASE_LABELS_PATH', 'S4J_SOURCE_BACKED_DRAFTS_PATH']) {
      expect(env[key]).toContain(path.join('server', 'data', 'demo-workspace'))
      expect(env[key].endsWith('.json')).toBe(true)
    }
    for (const key of ['S4J_VALIDATION_SNAPSHOT_ROOT', 'S4J_VALIDATION_WORK_ROOT', 'S4J_VALIDATION_REPORT_ROOT']) {
      expect(env[key]).toContain(path.join('server', 'data', 'demo-runtime'))
    }
    expect(resolveDemoRuntimePaths().dbPath).toBe(resolveDemoDbPath())
    expect(() => assertDemoDatabaseReady({ rootDir: dir })).toThrow(/demo:seed/)
  })

  it('blocks synthetic records from formal snapshot export and data sync', () => {
    const dir = createTempDir()
    const targetPath = path.join(dir, 'accidents.json')
    expect(() => exportRuntimeAccidentsToSnapshot({
      accidents: [DEMO_ACCIDENTS[0]],
      targetPath,
      confirm: SNAPSHOT_EXPORT_CONFIRM
    })).toThrow(/合成演示/)
    expect(existsSync(targetPath)).toBe(false)

    const fakeRoot = path.join(dir, 'sync-root')
    mkdirSync(path.join(fakeRoot, 'server', 'workspace'), { recursive: true })
    writeFileSync(
      path.join(fakeRoot, 'server', 'workspace', 'accidents.json'),
      JSON.stringify({ count: 1, items: [DEMO_ACCIDENTS[0]] }),
      'utf8'
    )
    expect(() => syncAccidentSnapshot(fakeRoot)).toThrow(/synthetic demo/)
  })
})
