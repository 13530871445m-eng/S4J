import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { Router } from '../routes/router.js'
import registerGnn from '../routes/gnn.js'
import { createGnnRuntime } from '../services/gnn/runtime.js'

const createdDirs = []

function makeTempRoot(prefix) {
  const root = path.join(os.tmpdir(), `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`)
  mkdirSync(path.join(root, 'gnn-runs'), { recursive: true })
  createdDirs.push(root)
  return root
}

afterEach(() => {
  while (createdDirs.length > 0) {
    rmSync(createdDirs.pop(), { recursive: true, force: true })
  }
})

function createRuntime(root, extra = {}) {
  return createGnnRuntime({
    getAllAccidents: () => [],
    getPythonExecutable: () => 'python',
    runPythonJson: async () => ({ modules: {}, missing: [] }),
    gnnRunsDir: path.join(root, 'gnn-runs'),
    serverDir: path.join(root, 'server'),
    huggingfaceCacheDir: path.join(root, 'hf'),
    defaultSourceDir: path.join(root, 'accimap_gnn'),
    writeJsonFile: (file, payload) => writeFileSync(file, JSON.stringify(payload), 'utf8'),
    readJsonFile: (file, fallback) => {
      try {
        return JSON.parse(readFileSync(file, 'utf8'))
      } catch {
        return fallback
      }
    },
    ...extra
  })
}

describe('GNN inference runtime inspection and security gates', () => {
  it('disables the research plugin by default and reports disabled-research-plugin status', async () => {
    const root = makeTempRoot('s4j-gnn-disabled')
    const runtime = createRuntime(root, { env: {} })
    expect(runtime.inspectGnnInference()).toMatchObject({
      status: 'disabled-research-plugin',
      enabled: false,
      available: false,
      method: 'accimap-cause-overlap',
      missing: ['gnn-research-disabled']
    })
    expect(await runtime.startGnnTraining({})).toMatchObject({
      status: 'disabled-research-plugin',
      enabled: false
    })
    expect(await runtime.runGnnInference({ accident: { id: 1 }, accidents: [] })).toMatchObject({
      status: 'disabled-research-plugin',
      enabled: false
    })
  })

  it('keeps inference unavailable when enabled but no trained model or source directory exists', () => {
    const root = makeTempRoot('s4j-gnn-inspect')
    const runtime = createRuntime(root, { enableResearch: true })
    expect(runtime.inspectGnnInference()).toMatchObject({
      available: false,
      method: 'accimap-cause-overlap',
      missing: expect.arrayContaining(['gnn-source-dir', 'trained-model'])
    })
  })

  it('reports a trained checkpoint only when enabled and model.pt exists beside a completed run', () => {
    const root = makeTempRoot('s4j-gnn-model')
    const runDir = path.join(root, 'gnn-runs', 'gnn_1')
    mkdirSync(runDir, { recursive: true })
    mkdirSync(path.join(root, 'accimap_gnn'), { recursive: true })
    writeFileSync(path.join(runDir, 'status.json'), JSON.stringify({
      runId: 'gnn_1',
      status: 'completed',
      finishedAt: '2026-12-19T00:00:00.000Z'
    }))
    writeFileSync(path.join(runDir, 'model.pt'), 'checkpoint')
    const runtime = createRuntime(root, { enableResearch: true })
    expect(runtime.inspectGnnInference()).toMatchObject({
      available: true,
      method: 'gnn-node-score-cosine',
      checkpoint: expect.objectContaining({ runId: 'gnn_1' })
    })
  })

  it('blocks path traversal runId values and arbitrary sourceDir injections in runtime and routes', async () => {
    const root = makeTempRoot('s4j-gnn-sec')
    const runtime = createRuntime(root, { enableResearch: true })
    expect(() => runtime.readRunStatus('../escape')).toThrow(/无效/)
    expect(() => runtime.readRunStatus('..\\escape')).toThrow(/无效/)
    expect(() => runtime.readRunStatus('.')).toThrow(/无效/)
    await expect(runtime.startGnnTraining({ sourceDir: path.join(root, 'untrusted-dir') }))
      .rejects.toMatchObject({ code: 'GNN_SOURCE_DIR_FORBIDDEN' })
    await expect(runtime.runGnnInference({ accident: { id: 1 }, accidents: [], sourceDir: path.join(root, 'evil') }))
      .rejects.toMatchObject({ code: 'GNN_SOURCE_DIR_FORBIDDEN' })

    const sent = []
    const router = new Router()
    registerGnn(router, {
      sendJson: (_res, statusCode, payload) => sent.push({ statusCode, payload }),
      readJsonBody: async (req) => req.body || {},
      buildGnnExportPayload: runtime.buildGnnExportPayload,
      startGnnTraining: runtime.startGnnTraining,
      listGnnRuns: runtime.listGnnRuns,
      readRunStatus: runtime.readRunStatus,
      getPythonExecutable: () => 'python',
      checkGnnDependencies: runtime.checkGnnDependencies,
      inspectGnnInference: runtime.inspectGnnInference,
      runGnnInference: runtime.runGnnInference,
      resolveAccidentReference: () => ({ accident: { id: 1 }, accidents: [] }),
      isGnnResearchEnabled: () => false,
      DEFAULT_GNN_SOURCE_DIR: path.join(root, 'accimap_gnn')
    })

    const getRun = router.resolve('GET', '/api/gnn/train/..%2Fsecret')
    await getRun.handler({}, {}, new URL('http://local/api/gnn/train/..%2Fsecret'), getRun.params)
    expect(sent.at(-1)).toMatchObject({ statusCode: 400, payload: { code: 'GNN_INVALID_RUN_ID' } })

    const postTrain = router.resolve('POST', '/api/gnn/train')
    await postTrain.handler({ body: { sourceDir: path.join(root, 'evil') } }, {}, new URL('http://local/api/gnn/train'), {})
    expect(sent.at(-1)).toMatchObject({ statusCode: 403, payload: { code: 'GNN_SOURCE_DIR_FORBIDDEN' } })

    await postTrain.handler({ body: {} }, {}, new URL('http://local/api/gnn/train'), {})
    expect(sent.at(-1)).toMatchObject({ statusCode: 503, payload: { status: 'disabled-research-plugin', enabled: false } })

    const statusRoute = router.resolve('GET', '/api/gnn/inference/status')
    await statusRoute.handler({}, {}, new URL('http://local/api/gnn/inference/status'), {})
    expect(sent.at(-1)).toMatchObject({ statusCode: 200, payload: { status: 'disabled-research-plugin', enabled: false } })
  })
})
