import { createHash } from 'node:crypto'
import { mkdir, open, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

import { findSimilarByBm25 } from '../shared/services/similarity/bm25Similarity.js'
import { initializeAuthSchema } from '../server/auth/schema.js'
import { createCandidateArtifactSet } from '../server/validation/candidatePreparation.js'
import { canonicalStringify } from '../server/validation/canonical.js'
import { initializeValidationSchema } from '../server/validation/schema.js'
import {
  buildPythonCandidates,
  PythonWorkerPool,
  resolvePythonExecutable
} from '../server/pythonRuntime.js'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '..')
const serverDirectory = path.join(projectRoot, 'server')
const algorithmVersion = 'retrieval-candidate-pool-v1'
const featureSchemaVersion = 'retrieval-trace-feature-v1'
const structuredFields = ['事故类型', '工艺设备', '工艺操作', '运营阶段', '化工工艺', '行业']

function parseArguments(argv) {
  const options = { projectId: '' }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--project-id') options.projectId = String(argv[++index] || '').trim()
    else throw new Error(`未知参数：${argument}`)
  }
  if (!/^[a-z0-9][a-z0-9._-]{2,80}$/i.test(options.projectId)) throw new Error('必须提供有效的 --project-id。')
  return options
}

function sha256(value) {
  return createHash('sha256').update(String(value), 'utf8').digest('hex')
}

function loadAccidents(db) {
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

function normalized(value) {
  return String(value ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim()
}

function accidentText(accident = {}) {
  return [
    accident.事故名称,
    accident.事故类型,
    accident.工艺设备,
    accident.工艺操作,
    accident.运营阶段,
    accident.化工工艺,
    accident.直接原因,
    accident.间接原因
  ].map(normalized).filter(Boolean).join(' ')
}

function structuredScore(left = {}, right = {}) {
  let available = 0
  let matched = 0
  for (const field of structuredFields) {
    const leftValue = normalized(left[field])
    const rightValue = normalized(right[field])
    if (!leftValue || !rightValue) continue
    available += 1
    if (leftValue === rightValue || leftValue.includes(rightValue) || rightValue.includes(leftValue)) matched += 1
  }
  return available > 0 ? matched / available : 0
}

async function localModelRevision(cacheRoot) {
  const snapshots = path.join(cacheRoot, 'hub', 'models--sentence-transformers--paraphrase-multilingual-MiniLM-L12-v2', 'snapshots')
  try {
    const entries = (await readdir(snapshots, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
    return entries.at(-1) || 'unresolved-local-revision'
  } catch {
    return 'unresolved-local-revision'
  }
}

async function atomicWrite(targetPath, content) {
  const temporaryPath = `${targetPath}.tmp-${process.pid}`
  await writeFile(temporaryPath, content, 'utf8')
  await rename(temporaryPath, targetPath)
}

async function assertAbsent(filePath) {
  try {
    const handle = await open(filePath, 'wx')
    await handle.close()
    await rm(filePath, { force: true })
  } catch {
    throw new Error(`输出文件已经存在：${filePath}`)
  }
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  const databasePath = path.resolve(process.env.S4J_DB_PATH || path.join(serverDirectory, 'data', 's4j.sqlite'))
  const workRoot = path.resolve(process.env.S4J_VALIDATION_WORK_ROOT || path.join(serverDirectory, 'validation', 'work'))
  const outputDirectory = path.join(workRoot, options.projectId)
  const artifactPath = path.join(outputDirectory, 'candidate-pools.jsonl')
  const manifestPath = path.join(outputDirectory, 'candidate-pools-manifest.json')
  const huggingFaceCache = path.join(serverDirectory, 'data', 'python-cache', 'huggingface')
  process.env.HF_HOME ||= huggingFaceCache
  process.env.TRANSFORMERS_CACHE ||= huggingFaceCache

  const db = new DatabaseSync(databasePath)
  let pool
  try {
    initializeAuthSchema(db)
    initializeValidationSchema(db)
    const project = db.prepare('SELECT * FROM validation_projects WHERE id = ?').get(options.projectId)
    if (!project) throw new Error(`验证项目 ${options.projectId} 不存在。`)
    const caseRows = db.prepare(`
      SELECT case_id, raw_json, difficulty, partition_name, selection_order, candidate_pool_json
      FROM validation_cases WHERE project_id = ? ORDER BY selection_order
    `).all(options.projectId)
    if (caseRows.length !== 120) throw new Error(`验证项目必须恰好包含 120 条案例，当前为 ${caseRows.length} 条。`)
    if (caseRows.some((row) => String(row.candidate_pool_json || '[]') !== '[]')) {
      throw new Error('候选池已经存在；请创建新的验证项目版本，不能覆盖现有工件。')
    }
    const accidents = loadAccidents(db)
    const currentSignature = datasetSignature(accidents)
    if (currentSignature !== project.dataset_signature) throw new Error('事故数据集签名已变化，不能复用当前验证项目。')
    const selectedCases = caseRows.map((row) => ({
      caseId: String(row.case_id),
      accident: JSON.parse(row.raw_json),
      difficulty: row.difficulty,
      partition: row.partition_name,
      selectionOrder: row.selection_order
    }))

    const pythonExecutable = resolvePythonExecutable({
      candidates: buildPythonCandidates({ serverDir: serverDirectory }),
      probeTimeoutMs: 120000,
      requiredModules: ['sentence_transformers']
    })
    pool = new PythonWorkerPool({
      scriptName: 'similarity_worker.py',
      scriptDir: serverDirectory,
      getPythonExecutable: () => pythonExecutable,
      poolSize: 1,
      idleTimeoutMs: 900000
    })
    const semanticResult = await pool.request({
      rowsA: selectedCases.map((item) => accidentText(item.accident)),
      rowsB: accidents.map(accidentText)
    }, 900000)
    if (!Array.isArray(semanticResult?.matrix) || semanticResult.matrix.length !== selectedCases.length) {
      throw new Error('SBERT 返回的查询矩阵维度无效。')
    }
    if (semanticResult.matrix.some((row) => !Array.isArray(row) || row.length !== accidents.length)) {
      throw new Error('SBERT 返回的候选矩阵维度无效。')
    }
    const queryRowById = new Map(selectedCases.map((item, index) => [String(item.accident.id ?? item.caseId), index]))
    const accidentColumnById = new Map(accidents.map((item, index) => [String(item.id), index]))
    const rankers = {
      bm25: (query, corpus, limit) => findSimilarByBm25({ accident: query, allAccidents: corpus, limit })
        .map((item) => ({ id: item.accidentId, score: item.similarityScore, rawScore: item.bm25Raw })),
      sbert: (query, corpus, limit) => {
        const rowIndex = queryRowById.get(String(query.id))
        if (rowIndex == null) throw new Error(`SBERT 查询 ${query.id} 不在冻结选择中。`)
        const row = semanticResult.matrix[rowIndex]
        return corpus.map((item) => ({ id: String(item.id), score: Number(row[accidentColumnById.get(String(item.id))]) }))
          .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id))
          .slice(0, limit)
      },
      structured: (query, corpus, limit) => corpus.map((item) => ({ id: String(item.id), score: structuredScore(query, item) }))
        .sort((left, right) => right.score - left.score || left.id.localeCompare(right.id))
        .slice(0, limit)
    }
    const revision = await localModelRevision(huggingFaceCache)
    const rankerVersions = {
      bm25: 'bm25-robertson-zaragoza-k1-1.5-b-0.75',
      sbert: `paraphrase-multilingual-MiniLM-L12-v2@${revision}`,
      structured: 'structured-exact-contains-v1'
    }
    const prepared = await createCandidateArtifactSet(selectedCases, accidents, rankers, {
      projectId: options.projectId,
      expectedCaseCount: 120,
      seed: Number(project.seed),
      algorithmVersion,
      featureSchemaVersion,
      datasetSignature: currentSignature,
      rankerVersions
    })
    const artifactJsonl = `${prepared.cases.map((item) => canonicalStringify({
      caseId: item.caseId,
      selectionOrder: item.selectionOrder,
      candidatePool: item.candidatePool
    })).join('\n')}\n`
    const manifestJson = `${JSON.stringify(prepared.manifest, null, 2)}\n`

    await mkdir(outputDirectory, { recursive: true })
    await Promise.all([artifactPath, manifestPath].map(assertAbsent))
    await atomicWrite(artifactPath, artifactJsonl)
    await atomicWrite(manifestPath, manifestJson)

    const now = new Date().toISOString()
    const runId = `candidate-pool:${options.projectId}:${prepared.manifest.artifactHash.slice(0, 16)}`
    db.exec('BEGIN IMMEDIATE')
    try {
      const updateCase = db.prepare(`
        UPDATE validation_cases SET candidate_pool_json = ?, status = 'candidate-ready'
        WHERE project_id = ? AND case_id = ?
      `)
      for (const item of prepared.cases) updateCase.run(JSON.stringify(item.candidatePool), options.projectId, item.caseId)
      db.prepare(`
        INSERT INTO validation_runs (
          id, project_id, status, algorithm_version, feature_schema_version,
          dataset_signature, snapshot_hash, thresholds_json, metrics_json,
          failures_json, exit_code, created_by, started_at, completed_at
        ) VALUES (?, ?, 'prepared', ?, ?, ?, ?, ?, ?, '[]', 0, NULL, ?, ?)
      `).run(
        runId,
        options.projectId,
        algorithmVersion,
        featureSchemaVersion,
        currentSignature,
        prepared.manifest.artifactHash,
        project.thresholds_json,
        JSON.stringify({
          kind: 'candidate-pool-preparation',
          manifest: prepared.manifest,
          candidatePools: prepared.cases.map((item) => ({ caseId: item.caseId, candidatePool: item.candidatePool }))
        }),
        now,
        now
      )
      db.prepare(`
        UPDATE validation_projects SET status = 'candidate-ready', algorithm_version = ?,
          feature_schema_version = ?, updated_at = ? WHERE id = ?
      `).run(algorithmVersion, featureSchemaVersion, now, options.projectId)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      await Promise.all([artifactPath, manifestPath].map((filePath) => rm(filePath, { force: true }).catch(() => {})))
      throw error
    }
    process.stdout.write(`${JSON.stringify({
      ok: true,
      projectId: options.projectId,
      databasePath,
      artifactPath,
      manifestPath,
      artifactHash: prepared.manifest.artifactHash,
      caseCount: prepared.manifest.caseCount,
      poolSizes: prepared.manifest.poolSizes,
      controlDeficits: prepared.manifest.controlDeficits,
      rankerVersions
    }, null, 2)}\n`)
  } finally {
    pool?.shutdown()
    db.close()
  }
}

main().catch((error) => {
  process.stderr.write(`构建验证候选池失败：${error.message}\n`)
  process.exitCode = 1
})
