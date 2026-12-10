import { mkdir, open, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

import { initializeAuthSchema } from '../server/auth/schema.js'
import { createBlindRoundExport } from '../server/validation/roundExport.js'
import { initializeValidationSchema } from '../server/validation/schema.js'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(scriptDirectory, '..')

function parseArguments(argv) {
  const options = { projectId: '', round: '' }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--project-id') options.projectId = String(argv[++index] || '').trim()
    else if (argument === '--round') options.round = String(argv[++index] || '').trim().toLowerCase()
    else throw new Error(`未知参数：${argument}`)
  }
  if (!/^[a-z0-9][a-z0-9._-]{2,80}$/i.test(options.projectId)) throw new Error('必须提供有效的 --project-id。')
  if (!['a', 'b'].includes(options.round)) throw new Error('--round 必须为 a 或 b。')
  return options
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

async function atomicWrite(targetPath, content) {
  const temporaryPath = `${targetPath}.tmp-${process.pid}`
  await writeFile(temporaryPath, content, 'utf8')
  await rename(temporaryPath, targetPath)
}

async function main() {
  const options = parseArguments(process.argv.slice(2))
  const databasePath = path.resolve(process.env.S4J_DB_PATH || path.join(projectRoot, 'server', 'data', 's4j.sqlite'))
  const workRoot = path.resolve(process.env.S4J_VALIDATION_WORK_ROOT || path.join(projectRoot, 'server', 'validation', 'work'))
  const outputDirectory = path.join(workRoot, options.projectId)
  const privateDirectory = path.join(outputDirectory, 'private')
  const inputPath = path.join(outputDirectory, `round-${options.round}-input.jsonl`)
  const privateMapPath = path.join(privateDirectory, `round-${options.round}-candidate-map.jsonl`)
  const manifestPath = path.join(outputDirectory, `round-${options.round}-input-manifest.json`)
  const db = new DatabaseSync(databasePath)
  try {
    initializeAuthSchema(db)
    initializeValidationSchema(db)
    const project = db.prepare('SELECT id FROM validation_projects WHERE id = ?').get(options.projectId)
    if (!project) throw new Error(`验证项目 ${options.projectId} 不存在。`)
    const rows = db.prepare(`
      SELECT case_id, raw_json, difficulty, partition_name, selection_order, candidate_pool_json
      FROM validation_cases WHERE project_id = ? ORDER BY selection_order
    `).all(options.projectId)
    if (rows.length !== 120) throw new Error(`盲审导出要求 120 条案例，当前为 ${rows.length} 条。`)
    const preparedCases = rows.map((row) => {
      const candidatePool = JSON.parse(row.candidate_pool_json || '[]')
      if (!candidatePool?.artifact?.candidates?.length) throw new Error(`案例 ${row.case_id} 尚未构建候选池。`)
      return {
        caseId: String(row.case_id),
        accident: JSON.parse(row.raw_json),
        difficulty: row.difficulty,
        partition: row.partition_name,
        selectionOrder: row.selection_order,
        candidatePool
      }
    })
    const exported = createBlindRoundExport(preparedCases, options)
    await mkdir(privateDirectory, { recursive: true })
    await Promise.all([inputPath, privateMapPath, manifestPath].map(assertAbsent))
    try {
      await atomicWrite(inputPath, exported.inputJsonl)
      await atomicWrite(privateMapPath, exported.privateMapJsonl)
      await atomicWrite(manifestPath, `${JSON.stringify(exported.manifest, null, 2)}\n`)
    } catch (error) {
      await Promise.all([inputPath, privateMapPath, manifestPath].map((filePath) => rm(filePath, { force: true }).catch(() => {})))
      throw error
    }
    process.stdout.write(`${JSON.stringify({
      ok: true,
      projectId: options.projectId,
      round: options.round,
      caseCount: exported.manifest.caseCount,
      inputPath,
      inputHash: exported.manifest.inputHash,
      privateMapPath,
      privateMapHash: exported.manifest.privateMapHash,
      manifestPath
    }, null, 2)}\n`)
  } finally {
    db.close()
  }
}

main().catch((error) => {
  process.stderr.write(`导出验证盲审轮次失败：${error.message}\n`)
  process.exitCode = 1
})
