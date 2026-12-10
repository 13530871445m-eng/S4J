import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import {
  computeScmPosterior,
  clearScmCache,
  computeAccimapHeuristicPosterior
} from '../services/accimapInference.js'

const makeAccident = (id, overrides = {}) => ({
  id,
  事故名称: `事故-${id}`,
  事故类型: '爆炸',
  直接原因: '设备故障',
  间接原因: '管理缺失',
  工艺设备: '反应釜',
  单元操作: '加热',
  工艺操作: '升温',
  运营阶段: '生产',
  行业: '精细化工',
  省份: '江苏',
  伤亡人数: 0,
  死亡人数: 1,
  受伤人数: 2,
  经济损失: '100',
  accimapCauseRecords: [
    { num: 11, levelId: 4, label: '安全责任与管理落实差', confidence: 0.8, source: 'manual' },
    { num: 29, levelId: 1, label: '设备故障', confidence: 0.9, source: 'manual' }
  ],
  ...overrides
})

const sampleAccidents = [makeAccident(1), makeAccident(2, { 事故类型: '火灾' })]

describe('computeScmPosterior SCM 降级路径', () => {
  beforeEach(() => {
    clearScmCache()
    vi.restoreAllMocks()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('fetch 失败时应返回 heuristic-fallback', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')))

    const result = await computeScmPosterior({ accidents: sampleAccidents })

    expect(result.source).toBe('heuristic-fallback')
    expect(result.structure_source).toBe('expert-prior')
    expect(result.method).toBe('heuristic')
    expect(result.error).toContain('network down')
    expect(result.posterior).toBeDefined()
    expect(result.posterior.accidentProbability).toBeGreaterThan(0)
  })

  it('fetch 成功时应返回 scm', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          source: 'scm',
          structure_source: 'data-driven',
          method: 'scm',
          citation: 'Pearl (2009)',
          graph: { nodes: [], edges: [] }
        })
      })
    )

    const result = await computeScmPosterior({ accidents: sampleAccidents })

    expect(result.source).toBe('scm')
    expect(result.structure_source).toBe('data-driven')
    expect(result.method).toBe('scm')
    expect(result.citation).toBe('Pearl (2009)')
    expect(result.posterior.structure).toBeDefined()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('缓存命中时应返回 cache 且不再调用 fetch', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        source: 'scm',
        structure_source: 'data-driven',
        method: 'scm',
        citation: null
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const first = await computeScmPosterior({ accidents: sampleAccidents })
    expect(first.source).toBe('scm')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // 第二次相同输入应命中缓存
    const second = await computeScmPosterior({ accidents: sampleAccidents })
    expect(second.source).toBe('cache')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('Python 端自身降级时透传 heuristic-fallback 并缓存', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        source: 'heuristic-fallback',
        structure_source: 'expert-prior',
        method: 'heuristic',
        citation: null
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await computeScmPosterior({ accidents: sampleAccidents })
    expect(result.source).toBe('heuristic-fallback')
    expect(result.structure_source).toBe('expert-prior')

    // 第二次应命中缓存，source 标记为 cache
    const cached = await computeScmPosterior({ accidents: sampleAccidents })
    expect(cached.source).toBe('cache')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('fetch 返回非 ok 状态时应降级为 heuristic-fallback', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({})
      })
    )

    const result = await computeScmPosterior({ accidents: sampleAccidents })

    expect(result.source).toBe('heuristic-fallback')
    expect(result.error).toContain('500')
  })

  it('带 intervention 参数时仍能完成 SCM 推断', async () => {
    const fetchMock = vi.fn()
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          source: 'scm',
          structure_source: 'data-driven',
          method: 'scm',
          citation: null
        })
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          source: 'scm',
          method: 'counterfactual',
          citation: null,
          effect: -0.3
        })
      })
    vi.stubGlobal('fetch', fetchMock)

    const result = await computeScmPosterior({
      accidents: sampleAccidents,
      intervention: {
        variable: 'temperature',
        observedValue: 140,
        counterfactualValue: 100,
        outcome: 'explosion'
      }
    })

    expect(result.source).toBe('scm')
    expect(result.posterior.counterfactual).toBeDefined()
    expect(result.posterior.counterfactual.method).toBe('counterfactual')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('heuristic-fallback 与直接调用 computeAccimapHeuristicPosterior 结果一致', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))

    const scmResult = await computeScmPosterior({ accidents: sampleAccidents })
    const directResult = computeAccimapHeuristicPosterior({
      accident: sampleAccidents[0],
      allAccidents: sampleAccidents
    })

    expect(scmResult.source).toBe('heuristic-fallback')
    expect(scmResult.posterior.accidentProbability).toBe(directResult.accidentProbability)
    expect(scmResult.posterior.accidentId).toBe(directResult.accidentId)
  })
})
