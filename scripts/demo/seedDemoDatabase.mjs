import { existsSync, mkdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

import { assertSafeDatabasePath } from '../../server/security/dataPaths.js'
import { initializeWorkspaceTables } from '../../server/applicationRuntime.js'
import { initializeAccidentCurationSchema } from '../../server/services/workbench/accidentCurationSchema.js'
import { isSyntheticDemoRecord } from '../../shared/services/syntheticDemo.js'
import {
  DEMO_ACCIDENTS,
  DEMO_DATA_NOTICE,
  DEMO_DB_FILENAME,
  DEMO_FIVE_WHY,
  DEMO_IMPORTED_AT,
  DEMO_MEASURES,
  DEMO_SESSIONS,
  DEMO_SOURCE_NAME,
  DEMO_WORKSPACE_DIRNAME
} from './demoDataset.mjs'

const moduleDir = path.dirname(fileURLToPath(import.meta.url))
export const projectRoot = path.resolve(moduleDir, '..', '..')

const DEMO_IDS = new Set(DEMO_ACCIDENTS.map((accident) => String(accident.id)))
const PROTECTED_BASENAMES = new Set([
  's4j.sqlite',
  'accidents.json',
  'accidents.example.json',
  'reference_cases.json',
  'gold-case-labels.json',
  'gold-case-queue.json',
  'source-backed-drafts.json'
])

function demoError(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`
  }
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function parseJson(value, fallback = null) {
  try {
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

export function resolveDemoDbPath({ dbPath, rootDir = projectRoot } = {}) {
  return dbPath
    ? path.resolve(dbPath)
    : path.join(rootDir, 'server', 'data', DEMO_DB_FILENAME)
}

export function resolveDemoSnapshotPath({ rootDir = projectRoot } = {}) {
  return path.join(rootDir, 'server', 'data', DEMO_WORKSPACE_DIRNAME, 'accidents.json')
}

export function assertDemoDatabasePath(candidate, { rootDir = projectRoot } = {}) {
  const resolved = path.resolve(candidate)
  assertSafeDatabasePath(resolved)
  const base = path.basename(resolved).toLowerCase()
  const normalized = resolved.replaceAll('\\', '/').toLowerCase()
  const rootNormalized = path.resolve(rootDir).replaceAll('\\', '/').toLowerCase()
  const realDbPath = path.join(rootDir, 'server', 'data', 's4j.sqlite').replaceAll('\\', '/').toLowerCase()
  const workspaceDir = path.join(rootDir, 'server', 'workspace').replaceAll('\\', '/').toLowerCase()
  const publicDataDir = path.join(rootDir, 'public', 'data').replaceAll('\\', '/').toLowerCase()

  if (normalized === realDbPath || base === 's4j.sqlite' || base.startsWith('s4j.sqlite-')) {
    throw demoError('DEMO_PATH_PROTECTED', `拒绝将 ${resolved} 作为合成演示库：该路径属于正式运行库，演示数据必须写入独立演示库。`)
  }
  if (PROTECTED_BASENAMES.has(base) || base.startsWith('.env')) {
    throw demoError('DEMO_PATH_PROTECTED', `拒绝将受保护文件 ${base} 作为合成演示库。`)
  }
  if (normalized.startsWith(`${workspaceDir}/`) || normalized.startsWith(`${publicDataDir}/`) || normalized.includes('/public/data/')) {
    throw demoError('DEMO_PATH_PROTECTED', '拒绝将正式快照目录或 public/data 目录下的文件作为合成演示库。')
  }
  if (!/\.(sqlite|sqlite3|db)$/i.test(base)) {
    throw demoError('DEMO_PATH_INVALID', '合成演示库必须使用 .sqlite、.sqlite3 或 .db 扩展名。')
  }
  // 保留变量以避免 rootNormalized 未使用；并明确拒绝指向项目根之外的同名受保护路径时仍依靠 basename 检查。
  void rootNormalized
  return resolved
}

function tableNames(db) {
  return db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((row) => String(row.name))
}

function quoteIdentifier(name) {
  return `"${String(name).replaceAll('"', '""')}"`
}

function expectedAccidentRows() {
  return DEMO_ACCIDENTS
    .map((accident) => ({
      external_id: String(accident.id),
      source_name: DEMO_SOURCE_NAME,
      payload: stableStringify(accident),
      imported_at: DEMO_IMPORTED_AT
    }))
    .sort((left, right) => left.external_id.localeCompare(right.external_id, 'en'))
}

function expectedMeasureRows() {
  return DEMO_MEASURES
    .map((measure) => ({
      id: measure.id,
      accident_id: measure.accidentId,
      measure_type: measure.measureType,
      content: measure.content,
      responsible: measure.responsible,
      due_date: measure.dueDate,
      verify_method: measure.verifyMethod,
      status: measure.status,
      created_at: measure.createdAt,
      updated_at: measure.updatedAt,
      closed_at: measure.closedAt,
      source_domain: measure.sourceDomain,
      source_ref_id: measure.sourceRefId
    }))
    .sort((left, right) => left.id.localeCompare(right.id, 'en'))
}

function expectedSessionRows() {
  return DEMO_SESSIONS
    .map((session) => ({
      id: session.id,
      accident_id: session.accidentId,
      method: session.method,
      hypothesis: session.hypothesis,
      evidence_json: JSON.stringify(session.evidence),
      conclusion: session.conclusion,
      created_by: session.createdBy,
      created_at: session.createdAt,
      updated_at: session.updatedAt
    }))
    .sort((left, right) => left.id.localeCompare(right.id, 'en'))
}

function expectedFiveWhyRows() {
  return DEMO_FIVE_WHY
    .map((entry) => ({
      accident_id: entry.accidentId,
      steps_json: JSON.stringify(entry.steps),
      updated_at: entry.updatedAt
    }))
    .sort((left, right) => left.accident_id.localeCompare(right.accident_id, 'en'))
}

function collectionCounts(db, tables) {
  const counts = {
    accidents: 0,
    measures: 0,
    sessions: 0,
    fiveWhy: 0
  }
  if (tables.includes('accidents')) counts.accidents = Number(db.prepare('SELECT COUNT(*) AS count FROM accidents').get().count || 0)
  if (tables.includes('accident_measures')) counts.measures = Number(db.prepare('SELECT COUNT(*) AS count FROM accident_measures').get().count || 0)
  if (tables.includes('analysis_sessions')) counts.sessions = Number(db.prepare('SELECT COUNT(*) AS count FROM analysis_sessions').get().count || 0)
  if (tables.includes('accident_five_why')) counts.fiveWhy = Number(db.prepare('SELECT COUNT(*) AS count FROM accident_five_why').get().count || 0)
  return counts
}

function curationRowsExact(db, tables) {
  const required = ['accident_measures', 'analysis_sessions', 'accident_five_why']
  if (!required.every((table) => tables.includes(table))) return false

  const measureRows = db.prepare(`
    SELECT id, accident_id, measure_type, content, responsible, due_date, verify_method,
           status, created_at, updated_at, closed_at, source_domain, source_ref_id
    FROM accident_measures
    ORDER BY id ASC
  `).all().map((row) => ({ ...row }))
  if (stableStringify(measureRows) !== stableStringify(expectedMeasureRows())) return false

  const sessionRows = db.prepare(`
    SELECT id, accident_id, method, hypothesis, evidence_json, conclusion, created_by, created_at, updated_at
    FROM analysis_sessions
    ORDER BY id ASC
  `).all().map((row) => ({ ...row }))
  if (stableStringify(sessionRows) !== stableStringify(expectedSessionRows())) return false

  const fiveWhyRows = db.prepare(`
    SELECT accident_id, steps_json, updated_at
    FROM accident_five_why
    ORDER BY accident_id ASC
  `).all().map((row) => ({ ...row }))
  return stableStringify(fiveWhyRows) === stableStringify(expectedFiveWhyRows())
}

export function inspectDemoDatabase(db) {
  const tables = tableNames(db)
  if (tables.length === 0) {
    return { state: 'empty', counts: collectionCounts(db, tables) }
  }
  let totalRows = 0
  for (const table of tables) {
    totalRows += Number(db.prepare(`SELECT COUNT(*) AS count FROM ${quoteIdentifier(table)}`).get().count || 0)
  }
  if (totalRows === 0) {
    return { state: 'empty', counts: collectionCounts(db, tables) }
  }
  if (!tables.includes('accidents')) {
    return { state: 'foreign', counts: collectionCounts(db, tables) }
  }

  const accidentRows = db.prepare(`
    SELECT external_id, source_name, payload, imported_at
    FROM accidents
    ORDER BY external_id ASC
  `).all().map((row) => ({ ...row }))
  const counts = collectionCounts(db, tables)

  if (accidentRows.length === 0) {
    return { state: 'foreign', counts }
  }

  const allRecordsAreSyntheticDemo = accidentRows.every((row) => {
    if (!DEMO_IDS.has(String(row.external_id))) return false
    const payload = parseJson(row.payload)
    return payload && isSyntheticDemoRecord(payload)
  })
  if (!allRecordsAreSyntheticDemo) {
    return { state: 'foreign', counts }
  }

  const normalizedAccidentRows = accidentRows.map((row) => ({
    external_id: String(row.external_id),
    source_name: String(row.source_name ?? ''),
    payload: stableStringify(parseJson(row.payload)),
    imported_at: String(row.imported_at ?? '')
  }))
  const accidentsExact = stableStringify(normalizedAccidentRows) === stableStringify(expectedAccidentRows())
  const curationExact = curationRowsExact(db, tables)
  if (accidentsExact && curationExact) {
    return { state: 'pure-demo', counts }
  }
  return { state: 'demo-modified', counts }
}

function insertDemoRows(db) {
  const insertAccident = db.prepare(`
    INSERT INTO accidents (external_id, source_name, payload, imported_at)
    VALUES (?, ?, ?, ?)
  `)
  for (const accident of DEMO_ACCIDENTS) {
    insertAccident.run(String(accident.id), DEMO_SOURCE_NAME, JSON.stringify(accident), DEMO_IMPORTED_AT)
  }

  const insertMeasure = db.prepare(`
    INSERT INTO accident_measures (
      id, accident_id, measure_type, content, responsible, due_date, verify_method,
      status, created_at, updated_at, closed_at, source_domain, source_ref_id, finding_link_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  for (const measure of DEMO_MEASURES) {
    insertMeasure.run(
      measure.id,
      measure.accidentId,
      measure.measureType,
      measure.content,
      measure.responsible,
      measure.dueDate,
      measure.verifyMethod,
      measure.status,
      measure.createdAt,
      measure.updatedAt,
      measure.closedAt,
      measure.sourceDomain,
      measure.sourceRefId,
      null
    )
  }

  const insertSession = db.prepare(`
    INSERT INTO analysis_sessions (
      id, accident_id, method, hypothesis, evidence_json, conclusion, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  for (const session of DEMO_SESSIONS) {
    insertSession.run(
      session.id,
      session.accidentId,
      session.method,
      session.hypothesis,
      JSON.stringify(session.evidence),
      session.conclusion,
      session.createdBy,
      session.createdAt,
      session.updatedAt
    )
  }

  const insertFiveWhy = db.prepare(`
    INSERT INTO accident_five_why (accident_id, steps_json, updated_at)
    VALUES (?, ?, ?)
  `)
  for (const entry of DEMO_FIVE_WHY) {
    insertFiveWhy.run(entry.accidentId, JSON.stringify(entry.steps), entry.updatedAt)
  }
}

function summaryFor(dbPath, state, extra = {}) {
  const statusCounts = {}
  for (const measure of DEMO_MEASURES) {
    statusCounts[measure.status] = (statusCounts[measure.status] || 0) + 1
  }
  return {
    dbPath,
    sourceName: DEMO_SOURCE_NAME,
    notice: DEMO_DATA_NOTICE,
    counts: state.counts,
    distinctMeasuresByStatus: statusCounts,
    ...extra
  }
}

export function seedDemoDatabase({ dbPath: requestedPath, rootDir = projectRoot } = {}) {
  const dbPath = assertDemoDatabasePath(resolveDemoDbPath({ dbPath: requestedPath, rootDir }), { rootDir })

  if (existsSync(dbPath)) {
    const readonlyDb = new DatabaseSync(dbPath, { readOnly: true })
    let existingState
    try {
      existingState = inspectDemoDatabase(readonlyDb)
    } catch (error) {
      throw demoError('DEMO_TARGET_UNREADABLE', `无法读取演示库目标 ${dbPath}：${error.message}。未写入任何数据。`)
    } finally {
      readonlyDb.close()
    }
    if (existingState.state === 'pure-demo') {
      return summaryFor(dbPath, existingState, { seeded: false, alreadySeeded: true })
    }
    if (existingState.state === 'demo-modified') {
      throw demoError(
        'DEMO_TARGET_MODIFIED',
        `演示库 ${dbPath} 中的合成演示数据已被修改或补充，拒绝覆盖。如需重置演示库，请先运行 npm run demo:clear，再重新运行 npm run demo:seed。`
      )
    }
    if (existingState.state !== 'empty') {
      throw demoError(
        'DEMO_TARGET_NOT_EMPTY',
        `演示库目标 ${dbPath} 已有数据，拒绝覆盖。请指定一个空库或新的独立演示库路径。`
      )
    }
  }

  mkdirSync(path.dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  try {
    db.exec('PRAGMA busy_timeout = 5000')
    const stateBefore = inspectDemoDatabase(db)
    if (stateBefore.state === 'pure-demo') {
      return summaryFor(dbPath, stateBefore, { seeded: false, alreadySeeded: true })
    }
    if (stateBefore.state !== 'empty') {
      throw demoError('DEMO_TARGET_NOT_EMPTY', `演示库目标 ${dbPath} 已有数据，拒绝覆盖。`)
    }

    initializeWorkspaceTables(db)
    initializeAccidentCurationSchema(db)
    db.exec('BEGIN IMMEDIATE')
    try {
      insertDemoRows(db)
      const countsAfter = collectionCounts(db, tableNames(db))
      const expectedCounts = {
        accidents: DEMO_ACCIDENTS.length,
        measures: DEMO_MEASURES.length,
        sessions: DEMO_SESSIONS.length,
        fiveWhy: DEMO_FIVE_WHY.length
      }
      if (stableStringify(countsAfter) !== stableStringify(expectedCounts)) {
        throw new Error(`演示数据写入数量不一致：${JSON.stringify(countsAfter)}`)
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      if (!(error instanceof Error)) throw error
      throw error
    }
    const finalState = inspectDemoDatabase(db)
    if (finalState.state !== 'pure-demo') {
      throw demoError('DEMO_SEED_VERIFY_FAILED', '演示数据写入后校验失败，未达到预期的一致性状态。')
    }
    return summaryFor(dbPath, finalState, { seeded: true, alreadySeeded: false })
  } finally {
    db.close()
  }
}

export function clearDemoDatabase({ dbPath: requestedPath, rootDir = projectRoot } = {}) {
  const dbPath = assertDemoDatabasePath(resolveDemoDbPath({ dbPath: requestedPath, rootDir }), { rootDir })
  const removed = []

  if (existsSync(dbPath)) {
    const readonlyDb = new DatabaseSync(dbPath, { readOnly: true })
    let state
    try {
      state = inspectDemoDatabase(readonlyDb)
    } catch (error) {
      throw demoError('DEMO_TARGET_UNREADABLE', `无法读取目标数据库 ${dbPath}：${error.message}。拒绝删除。`)
    } finally {
      readonlyDb.close()
    }
    if (!['empty', 'pure-demo', 'demo-modified'].includes(state.state)) {
      throw demoError('DEMO_TARGET_NOT_DEMO', `目标数据库 ${dbPath} 不是纯合成演示库，拒绝自动删除。请人工确认后手动处理。`)
    }
  }

  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const candidate = `${dbPath}${suffix}`
    if (!existsSync(candidate)) continue
    rmSync(candidate, { force: true })
    removed.push(candidate)
  }

  const defaultDbPath = path.resolve(resolveDemoDbPath({ rootDir }))
  if (dbPath === defaultDbPath) {
    for (const dirName of [DEMO_WORKSPACE_DIRNAME, 'demo-runtime']) {
      const dirPath = path.resolve(rootDir, 'server', 'data', dirName)
      const expectedDir = path.resolve(rootDir, 'server', 'data', dirName)
      if (dirPath === expectedDir && existsSync(dirPath)) {
        rmSync(dirPath, { recursive: true, force: true })
        removed.push(dirPath)
      }
    }
  }

  return { cleared: removed.length > 0, dbPath, removed }
}
