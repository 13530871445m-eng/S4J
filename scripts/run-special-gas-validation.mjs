import { createApplicationContext } from '../server/app/createContext.js'

const projectIdIndex = process.argv.indexOf('--project-id')
const projectId = projectIdIndex >= 0 ? process.argv[projectIdIndex + 1] : 'special-gas-cabinet-v1'
const context = createApplicationContext()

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
