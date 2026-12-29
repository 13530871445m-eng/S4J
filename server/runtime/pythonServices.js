import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import {
  PythonWorkerPool,
  createPythonExecutableResolver,
  createPythonUtf8Env,
  ensurePythonServiceOk
} from '../pythonRuntime.js'
import { createPythonServiceRegistry } from './pythonServiceRegistry.js'
import { createPythonSidecarClient } from './pythonSidecarClient.js'
import { SIDECAR_SERVICE_PATHS } from '../../shared/runtime/sidecarContract.js'

function pickExistingPython(candidates = []) {
  for (const candidate of candidates) {
    if (!candidate) continue
    if (candidate === 'python' || existsSync(candidate)) return candidate
  }
  return null
}

export function createPythonServices({
  serverDir,
  huggingfaceCacheDir,
  candidates,
  scriptRequirements
}) {
  const __dirname = serverDir
  const HUGGINGFACE_CACHE_DIR = huggingfaceCacheDir
  const DEFAULT_PYTHON_CANDIDATES = candidates
  const PYTHON_SCRIPT_REQUIREMENTS = scriptRequirements
  const pythonExecutableCache = new Map()
  const defaultPythonExecutableResolver = createPythonExecutableResolver({
    candidates: DEFAULT_PYTHON_CANDIDATES
  })
  const scriptPythonExecutableResolvers = new Map(
    Object.entries(PYTHON_SCRIPT_REQUIREMENTS).map(([scriptName, requiredModules]) => ([
      scriptName,
      createPythonExecutableResolver({
        candidates: DEFAULT_PYTHON_CANDIDATES,
        requiredModules
      })
    ]))
  )

  function createOneShotPythonPool(definition) {
    return {
      request(payload, timeoutMs = definition.timeoutMs) {
        return new Promise((resolve, reject) => {
          const pythonExecutable = getPythonExecutable(definition.scriptName)
          const scriptPath = path.join(__dirname, definition.scriptName)
          const child = spawn(pythonExecutable, [scriptPath], {
            cwd: __dirname,
            env: createPythonUtf8Env({
              ...process.env,
              HF_HOME: process.env.HF_HOME || HUGGINGFACE_CACHE_DIR,
              TRANSFORMERS_CACHE: process.env.TRANSFORMERS_CACHE || HUGGINGFACE_CACHE_DIR
            }),
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'pipe']
          })

          let stdout = ''
          let stderr = ''
          let timer = null
          let settled = false
          const finish = (error, result) => {
            if (settled) return
            settled = true
            if (timer) clearTimeout(timer)
            if (error) reject(error)
            else resolve(result)
          }

          if (timeoutMs > 0) {
            timer = setTimeout(() => {
              child.kill()
              finish(new Error('Python ' + definition.scriptName + ' timed out after ' + timeoutMs + 'ms'))
            }, timeoutMs)
          }

          child.stdout.on('data', (chunk) => { stdout += chunk.toString() })
          child.stderr.on('data', (chunk) => { stderr += chunk.toString() })
          child.on('error', (error) => finish(error))
          child.stdin.on('error', () => { /* ignore EPIPE */ })
          child.on('close', (code) => {
            if (code !== 0) {
              finish(new Error(stderr || stdout || 'Python exited with code ' + code))
              return
            }
            try {
              finish(null, ensurePythonServiceOk(JSON.parse(stdout.trim()), definition.scriptName))
            } catch (error) {
              finish(error)
            }
          })

          try {
            child.stdin.write(JSON.stringify(payload || {}))
            child.stdin.end()
          } catch (error) {
            finish(error)
          }
        })
      },
      shutdown() {}
    }
  }

  function getPythonExecutable(scriptName = '') {
    const cacheKey = scriptName || '__default__'
    const cached = pythonExecutableCache.get(cacheKey)
    if (cached?.error) throw cached.error
    if (cached?.executable) return cached.executable

    const resolver = scriptName ? scriptPythonExecutableResolvers.get(scriptName) : null
    try {
      const executable = (resolver || defaultPythonExecutableResolver)()
      pythonExecutableCache.set(cacheKey, { executable })
      return executable
    } catch (error) {
      const normalizedError = error instanceof Error ? error : new Error(String(error))
      pythonExecutableCache.set(cacheKey, { error: normalizedError })
      throw normalizedError
    }
  }

  function hasPythonRuntimeForScript(scriptName = '') {
    try {
      getPythonExecutable(scriptName)
      return true
    } catch {
      return false
    }
  }

  const useLegacyStdio = String(process.env.S4J_PYTHON_TRANSPORT || '').trim() === 'legacy-stdio'
  let sidecarClient = null

  function getSidecarClient() {
    if (!sidecarClient) {
      const pythonExecutable = pickExistingPython(DEFAULT_PYTHON_CANDIDATES) || getPythonExecutable('')
      sidecarClient = createPythonSidecarClient({
        pythonExecutable,
        serverDir: __dirname,
        env: {
          ...process.env,
          HF_HOME: process.env.HF_HOME || HUGGINGFACE_CACHE_DIR,
          TRANSFORMERS_CACHE: process.env.TRANSFORMERS_CACHE || HUGGINGFACE_CACHE_DIR,
          HF_HUB_OFFLINE: process.env.HF_HUB_OFFLINE || '1'
        }
      })
    }
    return sidecarClient
  }

  async function getPythonSidecarStatus({ start = false } = {}) {
    if (useLegacyStdio) {
      return { state: 'legacy-stdio', pid: null, rssMb: null, protocol: 'legacy-stdio' }
    }
    try {
      const client = getSidecarClient()
      if (start) {
        await client.start()
        return client.refreshHealth()
      }
      return client.status()
    } catch (error) {
      return {
        state: 'unavailable',
        pid: null,
        rssMb: null,
        protocol: 'sidecar.v1',
        message: error?.message || 'Python sidecar 不可用。'
      }
    }
  }

  const pythonServiceRegistry = createPythonServiceRegistry({
    serverDir: __dirname,
    candidates: DEFAULT_PYTHON_CANDIDATES,
    poolFactory: ({ definition }) => {
      if (!useLegacyStdio) {
        return {
          request: async (payload, timeoutMs) => {
            const pathname = SIDECAR_SERVICE_PATHS[definition.id]
            if (!pathname) throw new Error(`Sidecar path is not registered for ${definition.id}`)
            const body = await getSidecarClient().request(pathname, payload, timeoutMs)
            return ensurePythonServiceOk(body, definition.scriptName)
          },
          shutdown() {}
        }
      }
      return definition.transport === 'one-shot'
        ? createOneShotPythonPool(definition)
        : new PythonWorkerPool({
          scriptName: definition.scriptName,
          scriptDir: __dirname,
          getPythonExecutable: () => {
            try {
              return getPythonExecutable(definition.scriptName)
            } catch (error) {
              if (!definition.allowBasePythonFallback) throw error
              return getPythonExecutable('')
            }
          },
          env: {
            ...process.env,
            HF_HOME: process.env.HF_HOME || HUGGINGFACE_CACHE_DIR,
            TRANSFORMERS_CACHE: process.env.TRANSFORMERS_CACHE || HUGGINGFACE_CACHE_DIR
          },
          poolSize: definition.poolSize,
          idleTimeoutMs: definition.idleTimeoutMs
        })
    }
  })

  pythonServiceRegistry.register({
    id: 'similarity',
    scriptName: 'similarity_worker.py',
    requiredModules: [],
    timeoutMs: 120000,
    poolSize: 1
  })
  pythonServiceRegistry.register({
    id: 'bn',
    scriptName: 'bn_service.py',
    requiredModules: ['pgmpy', 'numpy', 'pandas'],
    timeoutMs: 120000,
    poolSize: 1
  })
  pythonServiceRegistry.register({
    id: 'trend',
    scriptName: 'trend_service.py',
    requiredModules: ['statsmodels', 'pandas'],
    timeoutMs: 120000,
    poolSize: 1
  })
  pythonServiceRegistry.register({
    id: 'causal',
    scriptName: 'causal_service.py',
    requiredModules: ['pgmpy'],
    timeoutMs: 120000,
    poolSize: 1,
    allowBasePythonFallback: true
  })
  pythonServiceRegistry.register({
    id: 'causal-structural',
    scriptName: 'causal_structural_learning.py',
    requiredModules: [],
    timeoutMs: 120000,
    poolSize: 1
  })
  pythonServiceRegistry.register({
    id: 'report-extract',
    scriptName: 'report_extract_service.py',
    requiredModules: ['pypdf', 'pdfplumber'],
    timeoutMs: 120000,
    transport: 'one-shot'
  })
  pythonServiceRegistry.register({
    id: 'special-gas',
    scriptName: 'python/special_gas/special_gas_worker.py',
    requiredModules: [],
    timeoutMs: 120000,
    poolSize: 1
  })

  const PYTHON_SERVICE_BY_SCRIPT = Object.freeze({
    'similarity_service.py': 'similarity',
    'similarity_worker.py': 'similarity',
    'bn_service.py': 'bn',
    'trend_service.py': 'trend',
    'causal_service.py': 'causal',
    'causal_structural_learning.py': 'causal-structural',
    'report_extract_service.py': 'report-extract',
    'special_gas_worker.py': 'special-gas',
    'special_gas_service.py': 'special-gas'
  })

  function runPythonService(scriptName, payload, timeoutMs = 0) {
    const serviceId = PYTHON_SERVICE_BY_SCRIPT[scriptName]
    if (!serviceId) {
      const error = new Error(`Python service is not registered for script: ${scriptName}`)
      error.code = 'PYTHON_SERVICE_NOT_REGISTERED'
      return Promise.reject(error)
    }
    return pythonServiceRegistry.run(serviceId, payload, timeoutMs)
  }

  function runPythonJson(args) {
    return new Promise((resolve, reject) => {
      const pythonExecutable = getPythonExecutable()
      const child = spawn(pythonExecutable, args, {
        cwd: path.resolve(__dirname, '..'),
        env: createPythonUtf8Env({
          ...process.env,
          HF_HOME: process.env.HF_HOME || HUGGINGFACE_CACHE_DIR,
          TRANSFORMERS_CACHE: process.env.TRANSFORMERS_CACHE || HUGGINGFACE_CACHE_DIR
        }),
        windowsHide: true
      })

      let stdout = ''
      let stderr = ''

      child.stdout.on('data', (chunk) => {
        stdout += chunk.toString()
      })
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString()
      })

      child.on('error', reject)
      child.on('close', (code) => {
        if (code !== 0) {
          reject(new Error(stderr || stdout || `Python exited with code ${code}`))
          return
        }

        try {
          resolve(JSON.parse(stdout.trim()))
        } catch {
          reject(new Error(stdout || 'Python output is not valid JSON.'))
        }
      })
    })
  }

  function shutdownPythonServices() {
    pythonServiceRegistry.shutdown()
    if (sidecarClient) {
      const client = sidecarClient
      sidecarClient = null
      void client.shutdown()
    }
  }

  return {
    runPythonService,
    runPythonJson,
    getPythonExecutable,
    hasPythonRuntimeForScript,
    pythonServiceRegistry,
    getPythonSidecarStatus,
    shutdownPythonServices
  }
}
