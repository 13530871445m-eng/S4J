import { describe, expect, it } from 'vitest'
import { buildCurationQueue } from '../services/workbench/curationQueue.js'

describe('curation queue', () => {
  const fixtures = [
    {
      id: 1,
      事故名称: '四层完整记录',
      事故类型: '容器爆炸',
      间接原因: '安全管理不到位',
      accimapCauses: [1, 7, 11, 18]
    },
    {
      id: 2,
      事故名称: '缺编码',
      事故类型: '泄漏',
      间接原因: '巡检不足',
      网址: 'https://example.test/missing.pdf',
      accimapCauses: []
    },
    {
      id: 3,
      事故名称: '缺间接原因',
      事故类型: '火灾',
      间接原因: '',
      accimapCauses: [1, 7, 11, 18]
    },
    {
      id: 4,
      事故名称: '无法归类的其他事故',
      事故类型: '其他',
      间接原因: '原因待查',
      accimapCauses: [1, 7, 11, 18]
    },
    {
      id: 5,
      事故名称: '同层四个编码',
      事故类型: '泄漏',
      间接原因: '阀门维护不足',
      accimapCauses: [27, 28, 29, 30]
    }
  ]

  it('lists accidents missing four-layer coverage, indirect causes, or classified as 其他', () => {
    const queue = buildCurationQueue(fixtures)

    expect(queue.progress.sampleCount).toBe(5)
    expect(queue.progress.completeLayerCount).toBe(3)
    expect(queue.progress.missingLayerCount).toBe(2)
    expect(queue.progress.missingIndirectCount).toBe(1)
    expect(queue.progress.gbOtherCount).toBe(1)
    expect(queue.progress.queuedCount).toBe(4)
    expect(queue.total).toBe(4)
    expect(queue.items.map((item) => item.id)).toEqual(['2', '3', '4', '5'])
    expect(queue.items[0].reasons).toContain('缺少四层 AcciMap 覆盖')
    expect(queue.items[0].sourceUrl).toBe('https://example.test/missing.pdf')
    expect(queue.items[1].reasons).toContain('缺少间接原因')
    expect(queue.items[2].reasons.some((reason) => reason.includes('其他'))).toBe(true)
    expect(queue.items[3].layerCount).toBe(1)
  })

  it('filters the queue by a single curation reason', () => {
    const missingLayers = buildCurationQueue(fixtures, { reason: 'missing-layers' })
    const missingIndirect = buildCurationQueue(fixtures, { reason: 'missing-indirect' })
    const gbOther = buildCurationQueue(fixtures, { reason: 'gb-other' })

    expect(missingLayers.items.map((item) => item.id)).toEqual(['2', '5'])
    expect(missingIndirect.items.map((item) => item.id)).toEqual(['3'])
    expect(gbOther.items.map((item) => item.id)).toEqual(['4'])
    expect(missingLayers.progress.queuedCount).toBe(4)
  })
})
