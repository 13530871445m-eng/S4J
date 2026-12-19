import { describe, expect, it } from 'vitest'
import { buildCurationQueue } from '../services/workbench/curationQueue.js'

describe('curation queue', () => {
  it('lists accidents missing AcciMap codes, indirect causes, or classified as 其他', () => {
    const queue = buildCurationQueue([
      {
        id: 1,
        事故名称: '完整记录',
        事故类型: '容器爆炸',
        间接原因: '安全管理不到位',
        accimapCauses: [21, 30]
      },
      {
        id: 2,
        事故名称: '缺编码',
        事故类型: '泄漏',
        间接原因: '巡检不足',
        accimapCauses: []
      },
      {
        id: 3,
        事故名称: '缺间接原因',
        事故类型: '火灾',
        间接原因: '',
        accimapCauses: [11]
      },
      {
        id: 4,
        事故名称: '无法归类的其他事故',
        事故类型: '其他',
        间接原因: '原因待查',
        accimapCauses: [8]
      }
    ])

    expect(queue.total).toBe(3)
    expect(queue.items.map((item) => item.id)).toEqual(['2', '3', '4'])
    expect(queue.items[0].reasons).toContain('缺少 AcciMap 编码')
    expect(queue.items[1].reasons).toContain('缺少间接原因')
    expect(queue.items[2].reasons.some((reason) => reason.includes('其他'))).toBe(true)
  })
})
