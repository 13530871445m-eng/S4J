import { describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { PythonWorkerPool, createPythonUtf8Env } from '../pythonRuntime.js'

function fakeChild() {
  const child = new EventEmitter()
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.stdin = new EventEmitter()
  child.stdin.write = vi.fn()
  child.kill = vi.fn()
  return child
}

describe('Python UTF-8 process boundary', () => {
  it('forces UTF-8 for Python standard input, output and error streams', () => {
    expect(createPythonUtf8Env({ EXISTING: 'kept' })).toMatchObject({
      EXISTING: 'kept',
      PYTHONIOENCODING: 'utf-8',
      PYTHONUTF8: '1'
    })
  })

  it('passes the UTF-8 environment to persistent Python workers', () => {
    let spawnOptions
    const child = fakeChild()
    const pool = new PythonWorkerPool({
      scriptName: 'worker.py',
      scriptDir: 'server',
      getPythonExecutable: () => 'python',
      spawnImpl: (_executable, _args, options) => { spawnOptions = options; return child }
    })

    expect(spawnOptions.env).toMatchObject({ PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' })
    pool.shutdown()
  })

  it('preserves the configured model cache environment for persistent workers', () => {
    let spawnOptions
    const child = fakeChild()
    const pool = new PythonWorkerPool({
      scriptName: 'worker.py',
      scriptDir: 'server',
      getPythonExecutable: () => 'python',
      env: { HF_HOME: 'cache/huggingface', TRANSFORMERS_CACHE: 'cache/huggingface' },
      spawnImpl: (_executable, _args, options) => { spawnOptions = options; return child }
    })

    expect(spawnOptions.env).toMatchObject({
      HF_HOME: 'cache/huggingface',
      TRANSFORMERS_CACHE: 'cache/huggingface'
    })
    pool.shutdown()
  })

  it('wires the one-shot JSON service through the UTF-8 environment helper', () => {
    const source = readFileSync('server/runtime/pythonServices.js', 'utf8')
    const serviceBlock = source.slice(source.indexOf('function createOneShotPythonPool'), source.indexOf('function getPythonExecutable'))
    expect(serviceBlock).toContain('createPythonUtf8Env')
  })

  it('registers every production Python service behind one registry adapter', () => {
    const source = readFileSync('server/runtime/pythonServices.js', 'utf8')
    for (const id of ['similarity', 'bn', 'trend', 'causal', 'report-extract']) {
      expect(source).toContain(`id: '${id}'`)
    }
    expect(source).toContain('pythonServiceRegistry.run')
  })

  it('keeps auxiliary Python processes on the same UTF-8 environment boundary', () => {
    const pythonSource = readFileSync('server/runtime/pythonServices.js', 'utf8')
    const gnnSource = readFileSync('server/services/gnn/runtime.js', 'utf8')
    const runJsonBlock = pythonSource.slice(pythonSource.indexOf('function runPythonJson'))
    const gnnBlock = gnnSource.slice(gnnSource.indexOf('async function startGnnTraining'))
    expect(runJsonBlock).toContain('env: createPythonUtf8Env')
    expect(gnnBlock).toContain('env: createPythonUtf8Env')
  })

  it('rejects queued work when Python cannot start', async () => {
    const pool = new PythonWorkerPool({
      scriptName: 'worker.py',
      scriptDir: 'server',
      getPythonExecutable: () => { throw new Error('no python') },
      spawnImpl: () => { throw new Error('should not spawn') }
    })
    await expect(pool.request({ cmd: 'ping' })).rejects.toThrow(/no python/)
    pool.shutdown()
  })

  it('kills a worker after a failed result', async () => {
    const child = fakeChild()
    const pool = new PythonWorkerPool({
      scriptName: 'worker.py',
      scriptDir: 'server',
      getPythonExecutable: () => 'python',
      spawnImpl: () => child
    })
    const pending = pool.request({ cmd: 'x' })
    child.stdout.emit('data', '{"status":"error","message":"boom"}\n')
    await expect(pending).rejects.toThrow(/boom/)
    expect(child.kill).toHaveBeenCalledWith('SIGKILL')
    pool.shutdown()
  })
})
