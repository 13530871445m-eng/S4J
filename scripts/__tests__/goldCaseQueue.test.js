import { describe, expect, it } from 'vitest'
import { buildGoldCaseQueue } from '../build-gold-case-queue.mjs'

describe('gold-case queue', () => {
  it('selects source-linked official records and leaves labels empty', () => {
    const queue = buildGoldCaseQueue([
      {
        id: 1,
        事故名称: '有 PDF 原文',
        网址: 'https://example.test/report.pdf',
        间接原因: '',
        accimapCauses: [29]
      },
      {
        id: 2,
        事故名称: '无来源',
        网址: '',
        accimapCauses: []
      },
      {
        id: 3,
        事故名称: '启发式回填不得入选',
        网址: 'https://example.test/other',
        _backfillSource: 'heuristic-20260729',
        accimapCauses: [1, 7, 11, 18]
      },
      ...Array.from({ length: 24 }, (_, index) => ({
        id: index + 10,
        事故名称: `来源事故 ${index + 10}`,
        网址: `https://example.test/${index + 10}`,
        间接原因: '',
        accimapCauses: []
      }))
    ], { limit: 25 })

    expect(queue.targetCount).toBe(25)
    expect(queue.items.every((item) => item.sourceUrl)).toBe(true)
    expect(queue.items.some((item) => item.id === '2')).toBe(false)
    expect(queue.items.some((item) => item.id === '3')).toBe(false)
    expect(queue.items[0].sourceKind).toBe('pdf')
    expect(queue.items[0].labels.accimapCauses).toEqual([])
    expect(queue.items[0].labels['间接原因']).toBe('')
    expect(queue.items[0].labels.measures).toEqual([])
    expect(queue.labelingStatus).toBe('unlabeled')
  })
})
