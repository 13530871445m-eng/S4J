import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { initializeAuthSchema } from '../server/auth/schema.js'
import { initializeValidationSchema } from '../server/validation/schema.js'
import { createValidationRuntime } from '../server/validation/runtime.js'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '..')

function parseArguments(argv) {
  const options = { projectId: '', artifactsPath: '', bootstrapIterations: 1000 }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--project-id') options.projectId = String(argv[++index] || '').trim()
    else if (argument === '--artifacts') options.artifactsPath = String(argv[++index] || '').trim()
    else if (argument === '--database') options.databasePath = String(argv[++index] || '').trim()
    else if (argument === '--snapshot-root') options.snapshotRoot = String(argv[++index] || '').trim()
    else if (argument === '--work-root') options.workRoot = String(argv[++index] || '').trim()
    else if (argument === '--report-root') options.reportRoot = String(argv[++index] || '').trim()
    else if (argument === '--bootstrap-iterations') options.bootstrapIterations = Number(argv[++index])
    else throw new Error(`未知参数：${argument}`)
  }
  if (!/^[a-z0-9][a-z0-9._-]{2,80}$/i.test(options.projectId)) throw new Error('必须提供有效的 --project-id。')
  if (!Number.isInteger(options.bootstrapIterations) || options.bootstrapIterations <= 0) {
    throw new Error('--bootstrap-iterations 必须为正整数。')
  }
  return options
}

function defaultExecute(options) {
  const databasePath = path.resolve(options.databasePath || process.env.S4J_DB_PATH || path.join(projectRoot, 'server', 'data', 's4j.sqlite'))
  const snapshotRoot = path.resolve(options.snapshotRoot || process.env.S4J_VALIDATION_SNAPSHOT_ROOT || path.join(projectRoot, 'server', 'validation', 'snapshots'))
  const workRoot = path.resolve(options.workRoot || process.env.S4J_VALIDATION_WORK_ROOT || path.join(projectRoot, 'server', 'validation', 'work'))
  const reportRoot = path.resolve(options.reportRoot || process.env.S4J_VALIDATION_REPORT_ROOT || path.join(projectRoot, 'server', 'validation', 'reports'))
  const modelRecords = JSON.parse(readFileSync(path.join(projectRoot, 'server', 'data', 'workbenchModels.json'), 'utf8'))
  const db = new DatabaseSync(databasePath)
  try {
    initializeAuthSchema(db)
    initializeValidationSchema(db)
    const runtime = createValidationRuntime(db, { snapshotRoot, workRoot, reportRoot, modelRecords, allowInlineArtifacts: true })
    const body = { bootstrapIterations: options.bootstrapIterations }
    if (options.artifactsPath) body.algorithmArtifacts = JSON.parse(readFileSync(path.resolve(options.artifactsPath), 'utf8'))
    return runtime.runProject(options.projectId, body, { userId: null })
  } finally {
    db.close()
  }
}

export async function runValidationCli(argv = process.argv.slice(2), dependencies = {}) {
  const stdout = dependencies.stdout || ((text) => process.stdout.write(text))
  const stderr = dependencies.stderr || ((text) => process.stderr.write(text))
  try {
    const options = parseArguments(argv)
    const result = await (dependencies.execute || defaultExecute)(options)
    stdout(`${JSON.stringify(result, null, 2)}\n`)
    return Number(result?.exitCode) === 0 ? 0 : 1
  } catch (error) {
    stderr(`${JSON.stringify({ ok: false, code: error?.code || 'VALIDATION_CLI_ERROR', message: error?.message || String(error) }, null, 2)}\n`)
    return 1
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) process.exitCode = await runValidationCli()

export { defaultExecute, parseArguments }
