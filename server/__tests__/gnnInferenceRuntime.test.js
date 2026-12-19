import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { createGnnRuntime } from '../services/gnn/runtime.js'

function createRuntime(root) {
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
    }
  })
}

describe('GNN inference runtime inspection', () => {
  it('keeps inference unavailable when no trained model or source directory exists', () => {
    const root = path.join(os.tmpdir(), `s4j-gnn-inspect-${Date.now()}`)
    mkdirSync(path.join(root, 'gnn-runs'), { recursive: true })
    const runtime = createRuntime(root)
    expect(runtime.inspectGnnInference()).toMatchObject({
      available: false,
      method: 'accimap-cause-overlap',
      missing: expect.arrayContaining(['gnn-source-dir', 'trained-model'])
    })
  })

  it('reports a trained checkpoint only when model.pt exists beside a completed run', () => {
    const root = path.join(os.tmpdir(), `s4j-gnn-model-${Date.now()}`)
    const runDir = path.join(root, 'gnn-runs', 'gnn_1')
    mkdirSync(runDir, { recursive: true })
    mkdirSync(path.join(root, 'accimap_gnn'), { recursive: true })
    writeFileSync(path.join(runDir, 'status.json'), JSON.stringify({
      runId: 'gnn_1',
      status: 'completed',
      finishedAt: '2026-12-19T00:00:00.000Z'
    }))
    writeFileSync(path.join(runDir, 'model.pt'), 'checkpoint')
    const runtime = createRuntime(root)
    expect(runtime.inspectGnnInference()).toMatchObject({
      available: true,
      method: 'gnn-node-score-cosine',
      checkpoint: expect.objectContaining({ runId: 'gnn_1' })
    })
  })
})
