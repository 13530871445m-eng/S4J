import { describe, expect, it, vi } from 'vitest'
import { Router } from '../routes/router.js'
import registerWorkbench from '../routes/workbench.js'
import { createJobManager } from '../services/workbench/jobManager.js'

function createMemoryCache() {
  const values = new Map()
  const keyOf = (input) => JSON.stringify([input.cacheType, input.scopeKey, input.datasetSignature, input.algorithmVersion])
  return {
    get(input) { return values.get(keyOf(input)) || null },
    set(input) {
      const entry = {
        result: input.result,
        status: input.status || 'ready',
        updatedAt: input.updatedAt || null
      }
      values.set(keyOf(input), entry)
      return entry
    }
  }
}

function flushJobs() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

describe('workbench analysis routes', () => {
  it('exposes model and source registries without claiming unvalidated release', async () => {
    const responses = []
    const router = new Router()
    registerWorkbench(router, {
      getAllAccidents: () => [],
      getDatasetSignature: () => 'dataset:trust',
      sendJson: (_res, statusCode, payload) => responses.push({ statusCode, payload }),
      readJsonBody: async () => ({}),
      cache: createMemoryCache(),
      baseJobs: createJobManager({ concurrency: 2 }),
      deepJobs: createJobManager({ concurrency: 1 })
    })
    const url = new URL('http://localhost/api/workbench/trust')
    const match = router.resolve('GET', url.pathname)
    expect(match).not.toBeNull()
    await match.handler({}, {}, url, match.params)

    expect(responses.at(-1)).toMatchObject({
      statusCode: 200,
      payload: {
        sources: expect.any(Array),
        models: expect.arrayContaining([
          expect.objectContaining({ id: 'occurrence-risk', releaseStatus: 'disabled' })
        ])
      }
    })
    expect(responses.at(-1).payload.models.some((model) => model.releaseStatus === 'qualified')).toBe(false)
  })

  it('uses the released internal-validation overlay without upgrading it to qualified', async () => {
    const responses = []
    const getTrustRuntime = vi.fn(() => ({
      sourceRegistry: { list: () => [] },
      modelRegistry: {
        list: () => [{
          id: 'hybrid-retrieval',
          version: '1.0.0',
          releaseStatus: 'internally-validated',
          validationReportId: 'report-1'
        }]
      }
    }))
    const router = new Router()
    registerWorkbench(router, {
      db: {},
      getTrustRuntime,
      getAllAccidents: () => [],
      getDatasetSignature: () => 'dataset:trust',
      sendJson: (_res, statusCode, payload) => responses.push({ statusCode, payload }),
      readJsonBody: async () => ({}),
      cache: createMemoryCache(),
      baseJobs: createJobManager({ concurrency: 2 }),
      deepJobs: createJobManager({ concurrency: 1 })
    })
    const url = new URL('http://localhost/api/workbench/trust')
    const match = router.resolve('GET', url.pathname)
    await match.handler({}, {}, url, match.params)

    expect(getTrustRuntime).toHaveBeenCalledWith(expect.objectContaining({
      db: {}, datasetSignature: 'dataset:trust'
    }))
    expect(responses.at(-1).payload.models).toEqual([
      expect.objectContaining({ releaseStatus: 'internally-validated', validationReportId: 'report-1' })
    ])
    expect(responses.at(-1).payload.models.some((model) => model.releaseStatus === 'qualified')).toBe(false)
  })

  it('returns 202 for a cold request and later serves the deep-verified bundle', async () => {
    const responses = []
    const baseBundle = {
      accident: { id: '28' },
      analysis: {}, warning: {}, trace: {}, prediction: {},
      deepVerification: { status: 'pending', source: 'python' },
      meta: { datasetSignature: 'dataset:analysis', algorithmVersion: 'workbench-test' }
    }
    const verifiedBundle = {
      ...baseBundle,
      deepVerification: { status: 'ready', source: 'python' },
      meta: { ...baseBundle.meta, source: 'python' }
    }
    const buildBaseBundle = vi.fn(async () => baseBundle)
    const buildDeepVerifiedBundle = vi.fn(async () => verifiedBundle)
    const router = new Router()
    registerWorkbench(router, {
      getAllAccidents: () => [{ id: 28, 事故名称: '测试事故', 事故类型: '爆炸' }],
      getDatasetSignature: () => 'dataset:analysis',
      sendJson: (_res, statusCode, payload) => responses.push({ statusCode, payload }),
      readJsonBody: async () => ({ accidentId: '28' }),
      cache: createMemoryCache(),
      algorithmVersion: 'workbench-test',
      baseJobs: createJobManager({ concurrency: 2 }),
      deepJobs: createJobManager({ concurrency: 1 }),
      buildBaseBundle,
      buildDeepVerifiedBundle,
      buildReverseTrace: vi.fn(),
      buildForwardPredict: vi.fn(),
      runPythonService: vi.fn()
    })

    const postUrl = new URL('http://localhost/api/workbench/analysis')
    const postMatch = router.resolve('POST', postUrl.pathname)
    expect(postMatch).not.toBeNull()
    await postMatch.handler({}, {}, postUrl, postMatch.params)
    expect(responses.at(-1)).toMatchObject({
      statusCode: 200,
      payload: {
        status: 'partial',
        bundle: expect.objectContaining({
          accident: expect.objectContaining({ id: '28' }),
          prediction: expect.objectContaining({ status: 'pending' })
        })
      }
    })

    await flushJobs()
    await flushJobs()
    const statusUrl = new URL('http://localhost/api/workbench/analysis/28/status')
    const statusMatch = router.resolve('GET', statusUrl.pathname)
    expect(statusMatch).not.toBeNull()
    await statusMatch.handler({}, {}, statusUrl, statusMatch.params)

    expect(responses.at(-1)).toEqual({
      statusCode: 200,
      payload: { status: 'ready', revision: 'deep:ready:0', bundle: verifiedBundle }
    })
    expect(buildBaseBundle).toHaveBeenCalledOnce()
    expect(buildDeepVerifiedBundle).toHaveBeenCalledOnce()
  })

  it('rejects an unknown accident id without starting a job', async () => {
    const responses = []
    const buildBaseBundle = vi.fn()
    const router = new Router()
    registerWorkbench(router, {
      getAllAccidents: () => [],
      getDatasetSignature: () => 'dataset:empty',
      sendJson: (_res, statusCode, payload) => responses.push({ statusCode, payload }),
      readJsonBody: async () => ({ accidentId: '404' }),
      cache: createMemoryCache(),
      baseJobs: createJobManager({ concurrency: 2 }),
      deepJobs: createJobManager({ concurrency: 1 }),
      buildBaseBundle,
      buildDeepVerifiedBundle: vi.fn(),
      buildReverseTrace: vi.fn(),
      buildForwardPredict: vi.fn(),
      runPythonService: vi.fn()
    })
    const url = new URL('http://localhost/api/workbench/analysis')
    const match = router.resolve('POST', url.pathname)
    await match.handler({}, {}, url, match.params)
    expect(responses.at(-1)).toEqual({ statusCode: 404, payload: { message: '未找到事故记录。' } })
    expect(buildBaseBundle).not.toHaveBeenCalled()
  })

  it('omits the bundle when the client already has the same analysis revision', async () => {
    const responses = []
    const baseBundle = {
      accident: { id: '28' },
      analysis: { status: 'research' },
      warning: { status: 'research' },
      trace: { status: 'research' },
      prediction: { status: 'research' },
      occurrenceRisk: { status: 'disabled' },
      limitations: ['基础结果。'],
      deepVerification: { status: 'pending', source: 'python' },
      meta: { computedAt: '2026-12-11T05:00:00.000Z' }
    }
    const cache = createMemoryCache()
    cache.set({
      cacheType: 'workbench_base_bundle',
      scopeKey: '28',
      datasetSignature: 'dataset:analysis',
      algorithmVersion: 'workbench-test',
      result: baseBundle,
      status: 'base_ready',
      updatedAt: '2026-12-11T05:00:00.000Z'
    })
    const router = new Router()
    registerWorkbench(router, {
      getAllAccidents: () => [{ id: 28, 事故名称: '测试事故' }],
      getDatasetSignature: () => 'dataset:analysis',
      sendJson: (_res, statusCode, payload) => responses.push({ statusCode, payload }),
      readJsonBody: async () => ({}),
      cache,
      algorithmVersion: 'workbench-test',
      baseJobs: createJobManager({ concurrency: 2 }),
      deepJobs: createJobManager({ concurrency: 1 }),
      runPythonService: vi.fn()
    })

    const firstUrl = new URL('http://localhost/api/workbench/analysis/28/status')
    const firstMatch = router.resolve('GET', firstUrl.pathname)
    await firstMatch.handler({}, {}, firstUrl, firstMatch.params)
    const revision = responses.at(-1).payload.revision
    expect(responses.at(-1).payload.bundle).toEqual(baseBundle)

    const secondUrl = new URL(`http://localhost/api/workbench/analysis/28/status?revision=${encodeURIComponent(revision)}`)
    const secondMatch = router.resolve('GET', secondUrl.pathname)
    await secondMatch.handler({}, {}, secondUrl, secondMatch.params)

    expect(responses.at(-1)).toEqual({
      statusCode: 200,
      payload: { status: 'pending', revision, unchanged: true }
    })
    expect(responses.at(-1).payload.bundle).toBeUndefined()
  })
})
