import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApplicationContext } from '../server/app/createContext.js'

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const formalDb = path.join(rootDir, 'server', 'data', 's4j.sqlite')
const dbPath = process.env.S4J_DB_PATH ? path.resolve(process.env.S4J_DB_PATH) : ''
if (!dbPath) {
  console.log(JSON.stringify({
    exitCode: 1,
    validationStatus: 'research',
    failures: [{ code: 'SPECIAL_GAS_VALIDATION_DB_REQUIRED', message: '必须通过 S4J_DB_PATH 指向独立测试库，禁止写入正式库。' }]
  }, null, 2))
  process.exit(1)
}
if (dbPath === formalDb) {
  console.log(JSON.stringify({
    exitCode: 1,
    validationStatus: 'research',
    failures: [{ code: 'SPECIAL_GAS_VALIDATION_FORMAL_DB_FORBIDDEN', message: '禁止对正式库 server/data/s4j.sqlite 执行验证。' }]
  }, null, 2))
  process.exit(1)
}

const projectIdIndex = process.argv.indexOf('--project-id')
const projectId = projectIdIndex >= 0 ? process.argv[projectIdIndex + 1] : 'special-gas-cabinet-v1'
const context = createApplicationContext({ databasePath: dbPath })

try {
  const started = await context.specialGasValidationRunner.startRun(projectId)
  const completed = await started.promise
  const result = completed.result || {}
  console.log(JSON.stringify({
    ...result,
    projectId,
    runId: completed.id,
    runStatus: completed.status,
    message: result.failures?.[0]?.code || 'SPECIAL_GAS_VALIDATION_NOT_READY'
  }, null, 2))
  process.exitCode = Number(result.exitCode ?? (completed.status === 'complete' ? 0 : 1))
} catch (error) {
  const code = error?.code || 'SPECIAL_GAS_VALIDATION_NOT_READY'
  const exitCode = code === 'SPECIAL_GAS_VALIDATION_NOT_READY' ? 1 : 2
  console.log(JSON.stringify({ exitCode, validationStatus: 'research', projectId, failures: [{ code, message: error?.message || String(error) }], message: code }, null, 2))
  process.exitCode = exitCode
} finally {
  context.close()
}
