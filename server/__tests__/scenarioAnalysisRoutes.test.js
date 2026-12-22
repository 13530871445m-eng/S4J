import { describe, expect, it } from 'vitest'

import * as httpUtils from '../httpUtils.js'
import { buildScenarioRouter, buildRouter, Router } from '../routes/index.js'
import registerScenarioAnalysis, { createScenarioLru } from '../routes/scenarioAnalysis.js'
import { evaluateTrace } from '../services/scenarioAnalysis/reconstruction.js'

const accidents = [
  { id: '1', '事故类型': '爆炸', '运营阶段': '运行', '工艺设备': '反应釜', accimapCauses: [11, 27] },
  { id: '2', '事故类型': '爆炸', '运营阶段': '检维修', '工艺设备': '管线', accimapCauses: [13, 29] },
  { id: '3', '事故类型': '火灾', '运营阶段': '运行', '工艺设备': '储罐' },
  { id: '4', '事故类型': '火灾', '运营阶段': '检维修', '工艺设备': '泵' }
]

function createResponse() {
  return { statusCode: null, body: null }
}

function createDependencies(overrides = {}) {
  return {
    getAllAccidents: () => accidents,
    getCaseLibrarySignature: () => 'four-case-fixture',
    sendJson: (res, statusCode, body) => {
      res.statusCode = statusCode
      res.body = body
    },
    readJsonBody: async (req) => req.payload,
    traceEvaluator: ({ payload }) => ({ status: 'question', payload, question: { id: 'q-1' }, meta: {} }),
    warningEvaluator: ({ payload }) => ({ status: 'normal', payload }),
    barrierEvaluator: ({ payload }) => ({ status: 'ok', payload }),
    cache: createScenarioLru(),
    ...overrides
  }
}

async function request(router, method, pathname, payload) {
  const match = router.resolve(method, pathname)
  expect(match).not.toBeNull()
  const res = createResponse()
  await match.handler({ payload }, res, new URL(`http://localhost${pathname}`), match.params)
  return res
}

describe('scenario analysis routes', () => {
  it('catalog exposes supplied supported types and does not leak barrier state or defaults', async () => {
    const router = new Router()
    registerScenarioAnalysis(router, createDependencies())

    const res = await request(router, 'GET', '/api/scenario/catalog')

    expect(res.statusCode).toBe(200)
    expect(res.body.supportedAccidentTypes).toEqual([
      { id: 'explosion', label: '爆炸' },
      { id: 'fire', label: '火灾' }
    ])
    expect(res.body.scenarios.length).toBeGreaterThan(0)
    expect(res.body.scenarios[0]).toHaveProperty('sensorKeyframes')
    expect(res.body.barriers[0]).toEqual(expect.objectContaining({
      id: expect.any(String), name: expect.any(String), description: expect.any(String), coveredAccidentTypes: expect.any(Array)
    }))
    expect(res.body.barriers[0]).not.toHaveProperty('weight')
    expect(res.body.barriers[0]).not.toHaveProperty('protectedCauseNums')
    expect(res.body.barriers[0]).not.toHaveProperty('state')
    expect(res.body.meta).toEqual({ algorithmVersion: 'scenario-analysis-1.0.0' })
  })

  it('returns a trace result and shares cache entries for semantically reordered input', async () => {
    let evaluatorCalls = 0
    const router = new Router()
    registerScenarioAnalysis(router, createDependencies({
      traceEvaluator: ({ payload }) => {
        evaluatorCalls += 1
        return { status: 'question', question: { id: 'q-1' }, payload, meta: { evaluator: true } }
      }
    }))

    const first = await request(router, 'POST', '/api/scenario/trace/evaluate', {
      observedAccidentTypes: ['fire', 'explosion'],
      answers: [{ questionId: 'q-b', answer: 'no' }, { questionId: 'q-a', answer: 'yes' }]
    })
    const second = await request(router, 'POST', '/api/scenario/trace/evaluate', {
      answers: [{ answer: 'yes', questionId: 'q-a' }, { answer: 'no', questionId: 'q-b' }],
      observedAccidentTypes: ['explosion', 'fire']
    })

    expect(first.statusCode).toBe(200)
    expect(first.body.status).toBe('question')
    expect(first.body.meta.cacheHit).toBe(false)
    expect(second.statusCode).toBe(200)
    expect(second.body.meta.cacheHit).toBe(true)
    expect(evaluatorCalls).toBe(1)
  })

  it('uses the scenario cache when the shared context also contains the workbench cache', async () => {
    const scenarioCache = createScenarioLru()
    const workbenchCache = {
      get: () => null,
      set: () => { throw new Error('workbench cache must not handle scenario results') }
    }
    const router = new Router()
    registerScenarioAnalysis(router, createDependencies({ cache: workbenchCache, scenarioCache }))

    const response = await request(router, 'POST', '/api/scenario/trace/evaluate', {
      observedAccidentTypes: ['explosion'],
      answers: []
    })

    expect(response.statusCode).toBe(200)
    expect(scenarioCache.size).toBe(1)
  })

  it('returns 400 only for invalid input and preserves uncovered domain results without writers', async () => {
    const databaseWriter = () => { throw new Error('database writes are forbidden') }
    const router = new Router()
    registerScenarioAnalysis(router, createDependencies({
      traceEvaluator: evaluateTrace,
      databaseWriter
    }))

    const invalid = await request(router, 'POST', '/api/scenario/trace/evaluate', { observedAccidentTypes: ['invalid'], answers: [] })
    const uncovered = await request(router, 'POST', '/api/scenario/trace/evaluate', { observedAccidentTypes: ['fire'], answers: [] })

    expect(invalid).toMatchObject({ statusCode: 400, body: { status: 'unsupported_accident_type', message: 'unsupported_accident_type' } })
    expect(uncovered).toMatchObject({ statusCode: 200, body: { status: 'case_coverage_insufficient' } })
  })

  it('rejects missing and unsupported barrier accident types before evaluating', async () => {
    let evaluatorCalls = 0
    const router = new Router()
    registerScenarioAnalysis(router, createDependencies({
      barrierEvaluator: () => {
        evaluatorCalls += 1
        return { status: 'ok' }
      }
    }))

    const missing = await request(router, 'POST', '/api/scenario/barrier/evaluate', {})
    const unsupported = await request(router, 'POST', '/api/scenario/barrier/evaluate', { potentialAccidentType: '不存在的事故类型' })

    expect(missing).toMatchObject({ statusCode: 400, body: { status: 'empty_observed_types', message: 'empty_observed_types' } })
    expect(unsupported).toMatchObject({ statusCode: 400, body: { status: 'unsupported_accident_type', message: 'unsupported_accident_type' } })
    expect(evaluatorCalls).toBe(0)
  })

  it('accepts the accident-type id returned by the catalog for barrier evaluation', async () => {
    const router = new Router()
    registerScenarioAnalysis(router, createDependencies({
      barrierEvaluator: (payload) => ({ status: 'ok', payload })
    }))

    const response = await request(router, 'POST', '/api/scenario/barrier/evaluate', {
      potentialAccidentType: 'explosion',
      barrierStates: { alarm: 'normal' }
    })

    expect(response).toMatchObject({
      statusCode: 200,
      body: {
        status: 'ok',
        payload: { potentialAccidentType: 'explosion', barrierStates: { alarm: 'normal' } }
      }
    })
  })

  it('expires after ten minutes, caps at 100 entries, and returns defensive copies', () => {
    let time = 0
    const cache = createScenarioLru({ now: () => time })
    const stored = { nested: { value: 1 } }
    cache.set('copy', stored)
    stored.nested.value = 2
    const received = cache.get('copy')
    received.nested.value = 3

    expect(cache.get('copy')).toEqual({ nested: { value: 1 } })
    time = 600001
    expect(cache.get('copy')).toBeNull()

    for (let index = 0; index <= 100; index += 1) cache.set(`entry-${index}`, { index })
    expect(cache.size).toBe(100)
    expect(cache.get('entry-0')).toBeNull()
    expect(cache.get('entry-100')).toEqual({ index: 100 })
  })

  it('parses a Chinese UTF-8 JSON body split across chunks without replacement characters', () => {
    const json = JSON.stringify({ observedAccidentTypes: ['爆炸'], answers: [] })
    const bytes = Buffer.from(json, 'utf8')
    const splitAt = bytes.indexOf(Buffer.from('爆', 'utf8')) + 1
    const chunks = [bytes.subarray(0, splitAt), bytes.subarray(splitAt)]
    expect(httpUtils.parseUtf8JsonChunks).toBeTypeOf('function')
    const payload = httpUtils.parseUtf8JsonChunks(chunks)

    expect(payload.observedAccidentTypes[0]).toBe('爆炸')
    expect(payload.observedAccidentTypes[0]).not.toContain('\uFFFD')
  })

  it('buildScenarioRouter leaves buildRouter construction behavior unchanged', () => {
    const legacy = buildRouter({})
    const scenario = buildScenarioRouter(createDependencies())

    expect(legacy).toBeInstanceOf(Router)
    expect(legacy.routes).toHaveLength(57)
    expect(legacy.routes.some((route) => route.pattern === '/api/gold-cases')).toBe(true)
    expect(legacy.routes.some((route) => route.pattern === '/api/source-backed-drafts')).toBe(true)
    expect(legacy.routes.some((route) => route.pattern === '/api/gnn/inference/status')).toBe(true)
    expect(legacy.routes.some((route) => route.pattern === '/api/gnn/infer')).toBe(true)
    expect(legacy.routes.some((route) => route.pattern.startsWith('/api/scenario/'))).toBe(false)
    expect(scenario.routes.map((route) => route.pattern)).toEqual([
      '/api/scenario/catalog',
      '/api/scenario/trace/evaluate',
      '/api/scenario/warning/evaluate',
      '/api/scenario/barrier/evaluate',
      '/api/scenario/report/docx'
    ])
  })
})
