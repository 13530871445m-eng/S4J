import { describe, expect, it, vi } from 'vitest'

import { createAnalysisWarmup } from '../services/analysisWarmup.js'

describe('analysis warmup', () => {
  it('caches workbench base bundles and does not call the old trace or predict builders', async () => {
    const accidents = [
      { id: 1, score: 10, 事故名称: '较低严重度' },
      { id: 2, score: 90, 事故名称: '较高严重度' }
    ]
    const bundle = { accident: { id: '2' }, analysis: { status: 'research' } }
    const stored = new Map()
    const cache = {
      get(input) {
        return stored.get(`${input.cacheType}:${input.scopeKey}:${input.datasetSignature}:${input.algorithmVersion}`) || null
      },
      set(input) {
        const entry = { result: input.result, status: input.status }
        stored.set(`${input.cacheType}:${input.scopeKey}:${input.datasetSignature}:${input.algorithmVersion}`, entry)
        return entry
      }
    }
    const buildBaseBundle = vi.fn(async () => bundle)
    const buildFullTrace = vi.fn()
    const buildForwardPredict = vi.fn()
    const warmup = createAnalysisWarmup({
      defaultLimit: 1,
      getAllAccidents: () => accidents,
      calculateSeverityScore: (accident) => accident.score,
      getDatasetSignature: () => 'dataset:warm',
      algorithmVersion: 'workbench-test',
      buildBaseBundle,
      buildFullTrace,
      buildForwardPredict,
      cache
    })

    await warmup.warmPersistentAnalysisCache('test')

    expect(buildFullTrace).not.toHaveBeenCalled()
    expect(buildForwardPredict).not.toHaveBeenCalled()
    expect(buildBaseBundle).toHaveBeenCalledTimes(1)
    expect(buildBaseBundle).toHaveBeenCalledWith(accidents[1], {
      accidents,
      datasetSignature: 'dataset:warm',
      algorithmVersion: 'workbench-test'
    })
    expect(buildBaseBundle.mock.calls[0][1].runPythonService).toBeUndefined()
    expect(cache.get({
      cacheType: 'workbench_base_bundle',
      scopeKey: '2',
      datasetSignature: 'dataset:warm',
      algorithmVersion: 'workbench-test'
    })).toEqual({ result: bundle, status: 'base_ready' })

    await warmup.warmPersistentAnalysisCache('test-again')
    expect(buildBaseBundle).toHaveBeenCalledTimes(1)
  })
})
