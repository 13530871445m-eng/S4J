import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

export const DEFAULT_PYTHON_PROBE_TIMEOUT_MS = 3000
export const DEFAULT_PYTHON_IMPORT_PROBE_TIMEOUT_MS = 12000
export const PYTHON_CALL_TIMEOUT_MS = 30000

export function createPythonUtf8Env(env = process.env) {
  return {
    ...env,
    PYTHONIOENCODING: 'utf-8',
    PYTHONUTF8: '1'
  }
}

function buildModuleImportProbeArgs(requiredModules = []) {
  const probeScript = [
    'import importlib, sys',
    'failed = []',
    'for name in sys.argv[1:]:',
    '    try:',
    '        importlib.import_module(name)',
    '    except Exception:',
    '        failed.append(name)',
    'sys.exit(0 if not failed else 3)'
  ].join('\n')

  return ['-c', probeScript, ...requiredModules]
}

export function buildPythonCandidates({
  serverDir,
  env = process.env
} = {}) {
  return [
    env.S4J_PYTHON_PATH,
    serverDir ? path.join(serverDir, '..', '.venv_runtime', 'Scripts', 'python.exe') : null,
    serverDir ? path.join(serverDir, '..', '.venv_runtime', 'bin', 'python') : null,
    serverDir ? path.join(serverDir, '.venv', 'Scripts', 'python.exe') : null,
    serverDir ? path.join(serverDir, '.venv', 'bin', 'python') : null,
    serverDir ? path.join(serverDir, '..', '.venv', 'Scripts', 'python.exe') : null,
    serverDir ? path.join(serverDir, '..', '.venv', 'bin', 'python') : null,
    'python'
  ].filter(Boolean)
}

export function canProbeCandidate(candidate, existsImpl = existsSync) {
  return candidate === 'python' || existsImpl(candidate)
}

export function isPythonCandidateUsable(candidate, {
  existsImpl = existsSync,
  spawnSyncImpl = spawnSync,
  probeTimeoutMs = DEFAULT_PYTHON_PROBE_TIMEOUT_MS,
  requiredModules = []
} = {}) {
  if (!candidate || !canProbeCandidate(candidate, existsImpl)) return false

  const result = spawnSyncImpl(
    candidate,
    requiredModules.length > 0
      ? buildModuleImportProbeArgs(requiredModules)
      : ['--version'],
    {
    windowsHide: true,
    encoding: 'utf8',
    timeout: requiredModules.length > 0
      ? Math.max(probeTimeoutMs, DEFAULT_PYTHON_IMPORT_PROBE_TIMEOUT_MS)
      : probeTimeoutMs,
    stdio: ['ignore', 'pipe', 'pipe']
    }
  )

  return !result?.error && result?.status === 0
}

export function resolvePythonExecutable({
  candidates = [],
  existsImpl = existsSync,
  spawnSyncImpl = spawnSync,
  probeTimeoutMs = DEFAULT_PYTHON_PROBE_TIMEOUT_MS,
  requiredModules = []
} = {}) {
  for (const candidate of candidates) {
    if (isPythonCandidateUsable(candidate, {
      existsImpl,
      spawnSyncImpl,
      probeTimeoutMs,
      requiredModules
    })) {
      return candidate
    }
  }
  const requirementText = requiredModules.length > 0
    ? ` for required modules: ${requiredModules.join(', ')}`
    : ''
  throw new Error(`No usable Python executable found among candidates${requirementText}: ${candidates.join(', ')}`)
}

export function createPythonExecutableResolver(options = {}) {
  let cached = null
  return () => {
    if (cached) return cached
    cached = resolvePythonExecutable(options)
    return cached
  }
}

export class PythonServiceBusinessError extends Error {
  constructor(message, { status = 'error', result = null, scriptName = 'python service' } = {}) {
    super(message)
    this.name = 'PythonServiceBusinessError'
    this.isBusinessError = true
    this.status = status
    this.result = result
    this.scriptName = scriptName
  }
}

export function ensurePythonServiceOk(result, scriptName = 'python service') {
  if (['missing', 'error', 'failed'].includes(result?.status)) {
    const detail = result.message || result.reason || result.modules?.join(', ') || result.missing?.join(', ')
    throw new PythonServiceBusinessError(
      detail || `${scriptName} returned ${result.status}`,
      { status: result.status, result, scriptName }
    )
  }
  return result
}

export class PythonWorkerPool {
  constructor({
    scriptName,
    scriptDir,
    getPythonExecutable,
    spawnImpl = spawn,
    env = process.env,
    poolSize = 1,
    idleTimeoutMs = 300000
  } = {}) {
    this.scriptName = scriptName
    this.scriptDir = scriptDir
    this.getPythonExecutable = getPythonExecutable
    this.spawnImpl = spawnImpl
    this.env = env
    this.poolSize = poolSize
    this.idleTimeoutMs = idleTimeoutMs
    this.workers = []
    this.queue = []
    this.shuttingDown = false
    this.lastError = null
    this._ensureWorkers()
  }

  _ensureWorkers() {
    if (this.shuttingDown) return
    const aliveCount = this.workers.filter((w) => w.alive).length
    const need = this.poolSize - aliveCount
    for (let i = 0; i < need; i++) {
      this._spawnWorker()
    }
  }

  _spawnWorker() {
    let pythonExecutable
    try {
      pythonExecutable = this.getPythonExecutable()
      this.lastError = null
    } catch (error) {
      this.lastError = error
      return null
    }

    const scriptPath = path.join(this.scriptDir, this.scriptName)
    let child
    try {
      child = this.spawnImpl(pythonExecutable, [scriptPath], {
        cwd: this.scriptDir,
        env: createPythonUtf8Env(this.env),
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe']
      })
    } catch (error) {
      this.lastError = error
      return null
    }

    const worker = {
      child,
      alive: true,
      busy: false,
      timer: null,
      resetTimer: () => {
        if (worker.timer) clearTimeout(worker.timer)
        worker.timer = setTimeout(() => this._retireWorker(worker, { kill: true }), this.idleTimeoutMs)
        if (typeof worker.timer.unref === 'function') worker.timer.unref()
      }
    }

    child.on('error', (error) => {
      worker.alive = false
      this.lastError = error
      if (worker.timer) clearTimeout(worker.timer)
      this.workers = this.workers.filter((w) => w !== worker)
      this._processQueue()
    })

    child.on('close', () => {
      worker.alive = false
      if (worker.timer) clearTimeout(worker.timer)
      this.workers = this.workers.filter((w) => w !== worker)
      this._processQueue()
    })

    worker.resetTimer()
    this.workers.push(worker)
    return worker
  }

  _retireWorker(worker, { kill = false } = {}) {
    worker.alive = false
    worker.busy = false
    if (worker.timer) clearTimeout(worker.timer)
    this.workers = this.workers.filter((w) => w !== worker)
    if (kill) {
      try { worker.child.kill('SIGKILL') } catch (_) { /* process may already be dead */ }
    }
  }

  request(payload, timeoutMs = PYTHON_CALL_TIMEOUT_MS) {
    if (this.shuttingDown) return Promise.reject(new Error('Worker pool is shutting down'))
    return new Promise((resolve, reject) => {
      this.queue.push({ payload, timeoutMs, resolve, reject })
      this._processQueue()
    })
  }

  _processQueue() {
    if (this.shuttingDown || this.queue.length === 0) return
    try {
      this._ensureWorkers()
    } catch (error) {
      this.lastError = error
    }

    while (this.queue.length > 0) {
      const available = this.workers.find((worker) => worker.alive && !worker.busy)
      if (!available) break
      this._runJob(available, this.queue.shift())
    }

    if (this.queue.length === 0) return
    const aliveCount = this.workers.filter((worker) => worker.alive).length
    if (aliveCount === 0 && this.lastError) {
      const error = this.lastError instanceof Error ? this.lastError : new Error(String(this.lastError))
      const pending = this.queue.splice(0)
      for (const job of pending) job.reject(error)
    }
  }

  _runJob(worker, job) {
    worker.busy = true
    if (worker.timer) clearTimeout(worker.timer)

    const { payload, timeoutMs, resolve, reject } = job
    let stdout = ''
    let stderr = ''
    let settled = false
    let timeout = null

    const cleanup = () => {
      if (timeout) clearTimeout(timeout)
      worker.child.stdout?.removeListener?.('data', onData)
      worker.child.stderr?.removeListener?.('data', onErr)
      worker.child.removeListener?.('close', onClose)
      worker.child.removeListener?.('error', onProcessError)
      worker.child.stdin?.removeListener?.('error', onStdinError)
    }

    const finish = (err, result) => {
      if (settled) return
      settled = true
      cleanup()
      if (err) {
        if (err.isBusinessError === true) {
          // Worker returned a valid JSON business error and remains healthy; keep hot process alive.
          worker.busy = false
          worker.resetTimer()
          this._processQueue()
          reject(err)
          return
        }
        this._retireWorker(worker, { kill: true })
        this._processQueue()
        reject(err)
        return
      }
      worker.busy = false
      worker.resetTimer()
      this._processQueue()
      resolve(result)
    }

    const parseStdout = () => {
      const lines = stdout.split(/\r?\n/)
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim()
        if (!line) continue
        try {
          const result = JSON.parse(line)
          stdout = lines.slice(i + 1).join('\n')
          try {
            finish(null, ensurePythonServiceOk(result, this.scriptName))
          } catch (e) {
            finish(e)
          }
          return
        } catch {
          // Keep collecting until the worker emits a complete JSON line.
        }
      }
    }

    const onData = (chunk) => {
      stdout += chunk.toString()
      parseStdout()
    }
    const onErr = (chunk) => { stderr += chunk.toString() }
    const onClose = (code) => {
      if (!settled) finish(new Error(stderr || stdout || `Python worker exited with code ${code}`))
    }
    const onProcessError = (error) => {
      if (!settled) finish(error)
    }
    const onStdinError = (error) => {
      if (!settled) finish(error)
    }

    worker.child.stdout?.on?.('data', onData)
    worker.child.stderr?.on?.('data', onErr)
    worker.child.once?.('close', onClose)
    worker.child.once?.('error', onProcessError)
    worker.child.stdin?.once?.('error', onStdinError)

    timeout = setTimeout(() => {
      if (settled) return
      settled = true
      cleanup()
      this._retireWorker(worker, { kill: true })
      this._processQueue()
      reject(new Error(`Python worker '${this.scriptName}' timed out after ${timeoutMs}ms`))
    }, timeoutMs)
    if (typeof timeout.unref === 'function') timeout.unref()

    try {
      worker.child.stdin.write(JSON.stringify(payload || {}) + '\n')
    } catch (error) {
      finish(error)
    }
  }

  shutdown() {
    this.shuttingDown = true
    const pending = this.queue.splice(0)
    pending.forEach((job) => job.reject(new Error('Worker pool is shutting down')))
    this.workers.forEach((worker) => this._retireWorker(worker, { kill: true }))
    this.workers = []
  }
}
