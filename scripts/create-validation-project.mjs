import { createHash } from 'node:crypto'
import { mkdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

import { initializeAuthSchema } from '../server/auth/schema.js'
import { initializeValidationSchema } from '../server/validation/schema.js'
import { selectValidationCases } from '../server/validation/sampler.js'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '..')
const DEFAULT_THRESHOLDS = Object.freeze({
  retrieval: { recallAt10: 0.8, ndcgAt10: 0.7, mrr: 0.7 },
  trace: {
    nodePrecision: 0.8,
    nodeRecall: 0.7,
    nodeF1: 0.75,
    levelMacroF1: 0.75,
    evidenceSupportRate: 0.95,
    unsupportedNodeRateMax: 0.05
  }
})

function parseArguments(argv) {
  const options = { projectId: '', seed: 20260713, newVersion: false }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--project-id') options.projectId = String(argv[++index] || '').trim()
    else if (argument === '--seed') options.seed = Number(argv[++index])
    else if (argument === '--new-version') options.newVersion = true
    else throw new Error(`未知参数：${argument}`)
  }
  if (!/^[a-z0-9][a-z0-9._-]{2,80}$/i.test(options.projectId)) throw new Error('必须提供有效的 --project-id。')
  if (!Number.isInteger(options.seed)) throw new Error('--seed 必须是整数。')
  return options
}

function sha256(value) {
  return createHash('sha256').update(String(value)).digest('hex')
}

function loadAccidents(db) {
  const table = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='accidents'").get()
  if (!table) throw new Error('数据库中不存在 accidents 表。')
  return db.prepare('SELECT external_id, payload FROM accidents ORDER BY external_id').all().map((row) => {
    const accident = JSON.parse(row.payload)
    if (accident.id == null) accident.id = row.external_id
    return accident
  })
}

function datasetSignature(accidents) {
  return sha256(JSON.stringify(accidents
    .map((accident) => [String(accident.id), accident])
    .sort(([left], [right]) => left.localeCompare(right))))
}

function resolveProjectVersion(db, requestedId, allowNewVersion) {
  const rows = db.prepare(`
    SELECT id, version FROM validation_projects
    WHERE id = ? OR id LIKE ?
    ORDER BY version DESC
  `).all(requestedId, `${requestedId}-v%`)
  if (rows.length === 0) return { projectId: requestedId, version: 1 }
  if (!allowNewVersion) throw new Error(`验证项目 ${requestedId} 已存在；如需新版本请使用 --new-version。`)
  const version = Math.max(...rows.map((row) => Number(row.version) || 1)) + 1
  return { projectId: `${requestedId}-v${version}`, version }
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  const databasePath = path.resolve(process.env.S4J_DB_PATH || path.join(projectRoot, 'server', 'data', 's4j.sqlite'))
  const outputRoot = path.resolve(process.env.S4J_VALIDATION_DATASET_ROOT || path.join(projectRoot, 'server', 'validation', 'datasets'))
  const db = new DatabaseSync(databasePath)
  let temporaryManifestPath = ''
  try {
    initializeAuthSchema(db)
    initializeValidationSchema(db)
    const accidents = loadAccidents(db)
    const signature = datasetSignature(accidents)
    const selection = selectValidationCases(accidents, {
      seed: options.seed,
      datasetSignature: signature
    })
    const { projectId, version } = resolveProjectVersion(db, options.projectId, options.newVersion)
    const outputDirectory = path.join(outputRoot, projectId)
    const manifestPath = path.join(outputDirectory, 'selection-manifest.json')
    const now = new Date().toISOString()
    const manifestBase = {
      projectId,
      baseProjectId: options.projectId,
      projectVersion: version,
      createdAt: now,
      ...selection.manifest,
      selectedCaseIds: selection.cases.map((item) => item.caseId),
      cases: selection.cases.map((item) => ({
        caseId: item.caseId,
        accidentId: item.accidentId,
        accidentType: item.accidentType,
        duplicateGroup: item.duplicateGroup,
        difficulty: item.difficulty,
        difficultyScore: item.difficultyScore,
        difficultyReasons: item.difficultyReasons,
        partition: item.partition,
        selectionOrder: item.selectionOrder
      }))
    }
    const manifest = { ...manifestBase, manifestHash: sha256(JSON.stringify(manifestBase)) }
    await mkdir(outputRoot, { recursive: true })
    await mkdir(outputDirectory, { recursive: false })
    temporaryManifestPath = `${manifestPath}.tmp-${process.pid}`
    await writeFile(temporaryManifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')

    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare(`
        INSERT INTO validation_projects (
          id, version, status, dataset_signature, seed, algorithm_version,
          feature_schema_version, thresholds_json, selection_manifest_json,
          created_by, created_at, updated_at
        ) VALUES (?, ?, 'draft', ?, ?, ?, ?, ?, ?, NULL, ?, ?)
      `).run(
        projectId,
        version,
        signature,
        options.seed,
        'retrieval-trace-pending',
        'retrieval-trace-feature-v1',
        JSON.stringify(DEFAULT_THRESHOLDS),
        JSON.stringify(manifest),
        now,
        now
      )
      const insertCase = db.prepare(`
        INSERT INTO validation_cases (
          project_id, case_id, accident_id, duplicate_group, difficulty,
          partition_name, raw_json, candidate_pool_json, status,
          selection_order, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', 'selected', ?, ?)
      `)
      for (const item of selection.cases) {
        insertCase.run(
          projectId,
          item.caseId,
          item.accidentId,
          item.duplicateGroup,
          item.difficulty,
          item.partition,
          JSON.stringify(item.accident),
          item.selectionOrder,
          now
        )
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    await rename(temporaryManifestPath, manifestPath)
    temporaryManifestPath = ''
    process.stdout.write(`${JSON.stringify({
      ok: true,
      projectId,
      version,
      databasePath,
      manifestPath,
      counts: {
        total: selection.cases.length,
        difficult: selection.cases.filter((item) => item.difficulty === 'difficult').length,
        calibration: selection.cases.filter((item) => item.partition === 'calibration').length,
        test: selection.cases.filter((item) => item.partition === 'test').length
      },
      selectionHash: selection.manifest.selectionHash,
      manifestHash: manifest.manifestHash
    }, null, 2)}\n`)
  } finally {
    db.close()
    if (temporaryManifestPath) await rm(temporaryManifestPath, { force: true }).catch(() => {})
  }
}

main().catch((error) => {
  process.stderr.write(`创建验证项目失败：${error.message}\n`)
  process.exitCode = 1
})
