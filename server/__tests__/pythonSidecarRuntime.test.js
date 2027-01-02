import { afterAll, describe, expect, it } from 'vitest'
import path from 'node:path'
import { createPythonSidecarClient } from '../runtime/pythonSidecarClient.js'
import { buildPythonCandidates, createPythonExecutableResolver } from '../pythonRuntime.js'
import { PythonServiceBusinessError } from '../../shared/runtime/sidecarContract.js'

const serverDir = path.resolve('server')
const getPythonExecutable = createPythonExecutableResolver({
  candidates: buildPythonCandidates({ serverDir })
})
const pythonExecutable = getPythonExecutable()

describe('python sidecar.v1 runtime', () => {
  const client = createPythonSidecarClient({
    pythonExecutable,
    serverDir,
    env: { ...process.env, HF_HUB_OFFLINE: '1' }
  })

  afterAll(async () => {
    await client.shutdown()
  })

  it('starts once, keeps the same pid after a business error, and reports rss', async () => {
    const ready = await client.start()
    expect(ready.protocol).toBe('sidecar.v1')
    expect(ready.pid).toBeGreaterThan(0)

    const health = await client.request('/health')
    expect(health.ok).toBe(true)
    expect(health.pid).toBe(ready.pid)
    expect(health.rssMb == null || health.rssMb > 0).toBe(true)

    await expect(client.request('/v1/bn', { cmd: 'inference', model: null })).rejects.toBeInstanceOf(PythonServiceBusinessError)

    await new Promise((resolve) => setTimeout(resolve, 6000))
    const after = await client.request('/health')
    expect(after.pid).toBe(ready.pid)
    expect(client.status().pid).toBe(ready.pid)
    const built = await client.request('/v1/bn', {
      cmd: 'build',
      accidents: [{ accimapCauses: [27, 30] }, { accimapCauses: [27] }, { accimapCauses: [30, 28] }],
      cause_map: { 27: { num: 27, levelId: 1 }, 28: { num: 28, levelId: 1 }, 30: { num: 30, levelId: 1 } }
    })
    expect(built.status).toBe('ok')
    expect(Array.isArray(built.nodes)).toBe(true)
    expect(built.nodes.length).toBeGreaterThan(0)
  }, 40000)
})
