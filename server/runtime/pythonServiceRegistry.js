import { PythonWorkerPool, createPythonExecutableResolver } from '../pythonRuntime.js'

export function createPythonServiceRegistry({ serverDir, candidates = [], spawnImpl, poolFactory } = {}) {
  const definitions = new Map()
  const pools = new Map()

  function register(definition) {
    const id = String(definition?.id || '').trim()
    if (!id || definitions.has(id)) {
      throw new Error(`Python service definition is invalid or duplicated: ${id}`)
    }
    definitions.set(id, Object.freeze({
      timeoutMs: 120000,
      poolSize: 1,
      requiredModules: [],
      ...definition,
      id
    }))
  }

  function requireDefinition(id) {
    const definition = definitions.get(String(id))
    if (definition) return definition
    const error = new Error(`Python service is not registered: ${id}`)
    error.code = 'PYTHON_SERVICE_NOT_REGISTERED'
    throw error
  }

  function createDefaultPool(definition) {
    const getPythonExecutable = createPythonExecutableResolver({
      candidates,
      requiredModules: definition.requiredModules
    })
    return new PythonWorkerPool({
      scriptName: definition.scriptName,
      scriptDir: serverDir,
      getPythonExecutable,
      spawnImpl,
      poolSize: definition.poolSize,
      idleTimeoutMs: definition.idleTimeoutMs
    })
  }

  async function run(id, payload, timeoutMs) {
    const definition = requireDefinition(id)
    let pool = pools.get(definition.id)
    if (!pool) {
      pool = poolFactory
        ? poolFactory({ definition, serverDir, candidates, spawnImpl })
        : createDefaultPool(definition)
      pools.set(definition.id, pool)
    }
    return pool.request(payload || {}, Number(timeoutMs) > 0 ? Number(timeoutMs) : definition.timeoutMs)
  }

  function shutdown() {
    pools.forEach((pool) => pool.shutdown?.())
    pools.clear()
  }

  return Object.freeze({
    register,
    run,
    getStatus: (id) => definitions.get(String(id)) || null,
    shutdown
  })
}
