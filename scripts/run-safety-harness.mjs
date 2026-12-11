import path from 'node:path'
import process from 'node:process'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { buildBaseBundle, buildDeepVerifiedBundle } from '../server/services/workbench/analysisBundle.js'
import { runSafetyHarness } from '../server/services/workbench/safetyHarness.js'
import { WORKBENCH_ALGORITHM_VERSION } from '../server/services/workbench/overview.js'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function parseArguments(argv) {
  const options = { sampleLimit: 3, databasePath: '' }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--sample') options.sampleLimit = Number(argv[++index])
    else if (argument === '--database') options.databasePath = String(argv[++index] || '').trim()
    else throw new Error(`未知参数：${argument}`)
  }
  if (!Number.isInteger(options.sampleLimit) || options.sampleLimit < 0) {
    throw new Error('--sample 必须是非负整数。')
  }
  return options
}

function tableCount(db, table) {
  const allowed = new Set(['retrieval_judgments', 'trace_nodes'])
  if (!allowed.has(table)) return 0
  const exists = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
  if (!exists) return 0
  return Number(db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get().count) || 0
}

function loadDataset(databasePath) {
  const db = new DatabaseSync(databasePath)
  try {
    const exists = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'accidents'").get()
    if (!exists) return { accidents: [], datasetSignature: '', retrievalJudgmentCount: 0, traceNodeCount: 0 }
    const accidents = db.prepare('SELECT payload FROM accidents ORDER BY imported_at ASC, external_id ASC')
      .all()
      .map((row) => JSON.parse(row.payload))
    const signature = db.prepare("SELECT COUNT(*) AS count, COALESCE(MAX(imported_at), '') AS maxImportedAt FROM accidents").get()
    return {
      accidents,
      datasetSignature: `${signature.count}:${signature.maxImportedAt}`,
      retrievalJudgmentCount: tableCount(db, 'retrieval_judgments'),
      traceNodeCount: tableCount(db, 'trace_nodes')
    }
  } finally {
    db.close()
  }
}

function defaultExecute(options) {
  const databasePath = path.resolve(options.databasePath || process.env.S4J_DB_PATH || path.join(projectRoot, 'server', 'data', 's4j.sqlite'))
  const dataset = loadDataset(databasePath)
  return runSafetyHarness({
    accidents: dataset.accidents,
    datasetSignature: dataset.datasetSignature,
    algorithmVersion: WORKBENCH_ALGORITHM_VERSION,
    sampleLimit: options.sampleLimit,
    buildBaseBundle,
    buildDeepVerifiedBundle
  }).then((report) => {
    const limitations = [...report.limitations]
    if (dataset.retrievalJudgmentCount > 0) {
      limitations.push(`库内有 ${dataset.retrievalJudgmentCount} 条检索评判，尚未冻结成带排序的评测案例，检索指标仍为不可评。`)
    }
    if (dataset.traceNodeCount > 0) {
      limitations.push(`库内有 ${dataset.traceNodeCount} 条溯源节点标注，尚未冻结成评测案例，溯源指标仍为不可评。`)
    }
    return {
      ...report,
      dataset: {
        ...report.dataset,
        retrievalJudgmentCount: dataset.retrievalJudgmentCount,
        traceNodeCount: dataset.traceNodeCount
      },
      limitations
    }
  })
}

export async function runSafetyHarnessCli(argv = process.argv.slice(2), dependencies = {}) {
  const stdout = dependencies.stdout || ((text) => process.stdout.write(text))
  const stderr = dependencies.stderr || ((text) => process.stderr.write(text))
  try {
    const options = parseArguments(argv)
    const report = await (dependencies.execute || defaultExecute)(options)
    stdout(`${JSON.stringify(report, null, 2)}\n`)
    return Number(report?.exitCode) === 0 ? 0 : 1
  } catch (error) {
    stderr(`${JSON.stringify({ ok: false, code: 'SAFETY_HARNESS_ERROR', message: error?.message || String(error) }, null, 2)}\n`)
    return 1
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) process.exitCode = await runSafetyHarnessCli()

export { parseArguments, defaultExecute }
