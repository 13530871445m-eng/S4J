import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { Router } from '../routes/router.js'

const routeUrl = new URL('../routes/workbench.js', import.meta.url)

function createContext() {
  const accidents = Array.from({ length: 120 }, (_, index) => ({
    id: index + 1,
    事故名称: `事故 ${index + 1}`,
    事故类型: index % 2 === 0 ? '爆炸' : '火灾',
    时间: `2024.01.${String((index % 28) + 1).padStart(2, '0')}`,
    工艺设备: index % 2 === 0 ? '反应釜' : '储罐',
    死亡人数: index % 4,
    受伤人数: index % 3,
    D: index % 2 === 0 ? 360 : 80,
    直接原因: '不得出现在列表 DTO'
  }))
  const responses = []
  return {
    accidents,
    responses,
    ctx: {
      getAllAccidents: () => accidents,
      getDatasetSignature: () => 'dataset:routes',
      sendJson: vi.fn((_res, statusCode, payload) => responses.push({ statusCode, payload }))
    }
  }
}

describe('workbench overview routes', () => {
  it('rebuilds a cached overview created before statutory grade fields existed', async () => {
    const { default: registerWorkbench } = await import(routeUrl.href)
    const router = new Router()
    const { ctx, responses } = createContext()
    const cache = {
      get: vi.fn(() => ({
        result: {
          datasetSignature: 'dataset:routes',
          algorithmVersion: 'workbench-2.0.2',
          groups: [],
          historicalRisk: {
            sampleCount: 120,
            riskDistribution: [{ level: '重大风险', count: 120 }]
          }
        }
      })),
      set: vi.fn()
    }
    registerWorkbench(router, { ...ctx, cache })

    const overviewUrl = new URL('http://localhost/api/workbench/overview')
    const overviewMatch = router.resolve('GET', overviewUrl.pathname)
    await overviewMatch.handler({}, {}, overviewUrl, overviewMatch.params)

    expect(responses.at(-1).payload.historicalRisk.riskDistribution.map((item) => item.level)).toEqual([
      '一般事故',
      '较大事故',
      '重大事故',
      '特别重大事故'
    ])
    expect(responses.at(-1).payload.historicalRisk.standardRiskDistribution).toBeDefined()
    expect(cache.set).toHaveBeenCalled()
  })

  it('rebuilds a cached overview that still lacks unique-layer AcciMap coverage', async () => {
    const { default: registerWorkbench } = await import(routeUrl.href)
    const router = new Router()
    const { ctx, responses } = createContext()
    const cache = {
      get: vi.fn(() => ({
        result: {
          datasetSignature: 'dataset:routes',
          algorithmVersion: 'workbench-2.0.2',
          groups: [],
          historicalRisk: {
            sampleCount: 120,
            riskDistribution: [
              { level: '一般事故', count: 30 },
              { level: '较大事故', count: 30 },
              { level: '重大事故', count: 30 },
              { level: '特别重大事故', count: 30 }
            ],
            standardRiskDistribution: [{ level: '重大风险', count: 120 }],
            accidentGradeInferenceCount: 0
          }
        }
      })),
      set: vi.fn()
    }
    registerWorkbench(router, { ...ctx, cache })

    const overviewUrl = new URL('http://localhost/api/workbench/overview')
    const overviewMatch = router.resolve('GET', overviewUrl.pathname)
    await overviewMatch.handler({}, {}, overviewUrl, overviewMatch.params)

    expect(responses.at(-1).payload.historicalRisk.accimapCoverage).toEqual(expect.objectContaining({
      sampleCount: 120,
      completeCount: 0
    }))
    expect(cache.set).toHaveBeenCalled()
  })

  it('rebuilds historical risk when an older cached overview has no summary', async () => {
    const { default: registerWorkbench } = await import(routeUrl.href)
    const router = new Router()
    const { ctx, responses } = createContext()
    const cache = {
      get: vi.fn(() => ({
        result: {
          datasetSignature: 'dataset:routes',
          algorithmVersion: 'workbench-2.0.2',
          groups: []
        }
      })),
      set: vi.fn()
    }
    registerWorkbench(router, { ...ctx, cache })

    const overviewUrl = new URL('http://localhost/api/workbench/overview')
    const overviewMatch = router.resolve('GET', overviewUrl.pathname)
    expect(overviewMatch).not.toBeNull()
    await overviewMatch.handler({}, {}, overviewUrl, overviewMatch.params)

    expect(responses.at(-1)).toMatchObject({
      statusCode: 200,
      payload: { historicalRisk: { sampleCount: 120 } }
    })
    expect(cache.set).toHaveBeenCalled()
  })

  it('registers overview and bounded paged accident endpoints', async () => {
    expect(existsSync(fileURLToPath(routeUrl))).toBe(true)
    if (!existsSync(fileURLToPath(routeUrl))) return
    const { default: registerWorkbench } = await import(routeUrl.href)
    const router = new Router()
    const { ctx, responses } = createContext()
    registerWorkbench(router, ctx)

    const overviewUrl = new URL('http://localhost/api/workbench/overview?equipment=反应釜')
    const overviewMatch = router.resolve('GET', overviewUrl.pathname)
    expect(overviewMatch).not.toBeNull()
    await overviewMatch.handler({}, {}, overviewUrl, overviewMatch.params)
    expect(responses.at(-1)).toMatchObject({
      statusCode: 200,
      payload: {
        datasetSignature: 'dataset:routes',
        groups: [{ accidentType: '爆炸', count: 60 }],
        historicalRisk: { sampleCount: 60 }
      }
    })

    const listUrl = new URL('http://localhost/api/workbench/accidents?accidentType=爆炸&limit=500')
    const listMatch = router.resolve('GET', listUrl.pathname)
    expect(listMatch).not.toBeNull()
    await listMatch.handler({}, {}, listUrl, listMatch.params)
    expect(responses.at(-1).statusCode).toBe(200)
    expect(responses.at(-1).payload.items).toHaveLength(60)
    expect(responses.at(-1).payload.items[0]).not.toHaveProperty('直接原因')
  })
})
