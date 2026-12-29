import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import {
  SIDECAR_TOKEN_HEADER,
  mapSidecarHttpStatus,
  parseSidecarReadyLine,
  shouldRestartSidecarOnError
} from '../../shared/runtime/sidecarContract.js'
import { createPythonUtf8Env } from '../pythonRuntime.js'

export function createPythonSidecarClient({
  pythonExecutable,
  serverDir,
  env = process.env,
  spawnImpl = spawn,
  fetchImpl = fetch,
  startTimeoutMs = 15000
} = {}) {
  let child = null
  let ready = null
  let starting = null
  let stderrTail = ''
  let lastRssMb = null
  const token = env.S4J_SIDECAR_TOKEN || randomBytes(24).toString('hex')

  function status() {
    return {
      state: ready ? 'ready' : (starting ? 'starting' : (child ? 'starting' : 'stopped')),
      pid: ready?.pid || child?.pid || null,
      port: ready?.port || null,
      rssMb: lastRssMb,
      protocol: 'sidecar.v1'
    }
  }

  async function start() {
    if (ready) return ready
    if (starting) return starting
    starting = new Promise((resolve, reject) => {
      const scriptPath = path.join(serverDir, 'python', 'sidecar_server.py')
      const spawned = spawnImpl(pythonExecutable, ['-B', scriptPath], {
        cwd: serverDir,
        env: createPythonUtf8Env({
          ...env,
          S4J_SIDECAR_TOKEN: token,
          S4J_SIDECAR_PARENT_PID: String(process.pid)
        }),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })
      child = spawned
      let stdout = ''
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        try { spawned.kill() } catch { /* already exited */ }
        reject(new Error('Python sidecar 启动超时。'))
      }, startTimeoutMs)

      spawned.stdout.on('data', (chunk) => {
        stdout += chunk.toString('utf8')
        const line = stdout.split(/\r?\n/).find((item) => item.trim())
        const parsed = parseSidecarReadyLine(line)
        if (parsed && !settled) {
          settled = true
          clearTimeout(timer)
          ready = parsed
          resolve(parsed)
        }
      })
      spawned.stderr.on('data', (chunk) => {
        stderrTail = (stderrTail + chunk.toString('utf8')).slice(-4000)
      })
      spawned.on('error', (error) => {
        if (child === spawned) {
          child = null
          ready = null
        }
        if (!settled) {
          settled = true
          clearTimeout(timer)
          reject(error)
        }
      })
      spawned.on('exit', (code) => {
        const wasReady = Boolean(ready)
        if (child === spawned) {
          child = null
          ready = null
          lastRssMb = null
        }
        if (!settled) {
          settled = true
          clearTimeout(timer)
          reject(new Error(stderrTail || `Python sidecar exited with code ${code}`))
        } else if (wasReady) {
          // Process death is recovered on the next request; business errors never kill it.
        }
      })
    }).finally(() => {
      starting = null
    })
    return starting
  }

  async function request(pathname, payload = {}, timeoutMs = 120000) {
    const info = await start()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetchImpl(`http://127.0.0.1:${info.port}${pathname}`, {
        method: pathname === '/health' ? 'GET' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          [SIDECAR_TOKEN_HEADER]: token
        },
        body: pathname === '/health' ? undefined : JSON.stringify(payload || {}),
        signal: controller.signal
      })
      const body = await response.json().catch(() => ({}))
      if (pathname === '/health' && Number.isFinite(Number(body?.rssMb)) && Number(body.rssMb) > 0) {
        lastRssMb = Number(body.rssMb)
      }
      const mapped = mapSidecarHttpStatus(response.status, body)
      if (!mapped.ok) throw mapped.error
      return body
    } catch (error) {
      if (shouldRestartSidecarOnError()) {
        await shutdown()
      }
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  async function refreshHealth() {
    if (!ready) return status()
    try {
      const body = await request('/health', {}, 2000)
      if (Number.isFinite(Number(body?.rssMb))) lastRssMb = Number(body.rssMb)
    } catch {
      // Health is observational; keep last known sidecar status.
    }
    return status()
  }

  async function shutdown() {
    const current = child
    if (!current) {
      ready = null
      lastRssMb = null
      return
    }
    try {
      if (ready) {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 2000)
        try {
          await fetchImpl(`http://127.0.0.1:${ready.port}/v1/shutdown`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              [SIDECAR_TOKEN_HEADER]: token
            },
            body: '{}',
            signal: controller.signal
          })
        } finally {
          clearTimeout(timer)
        }
      }
    } catch { /* ignore shutdown races */ }
    try { current.kill() } catch { /* already exited */ }
    child = null
    ready = null
    lastRssMb = null
  }

  return Object.freeze({ start, request, shutdown, status, refreshHealth, token })
}
