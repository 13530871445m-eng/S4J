import { describe, expect, it } from 'vitest'
import { buildAccimapLayers } from '../services/workbench/accimapLayers.js'

describe('buildAccimapLayers', () => {
  it('returns six ordered layers and preserves evidence-backed nodes only', () => {
    const result = buildAccimapLayers({
      nodes: [{
        id: 'accimap:27',
        label: '物料控制失效',
        accimapLevel: 1,
        evidenceRefs: ['case:1:直接原因']
      }],
      totalSamples: 516
    })

    expect(result).toHaveLength(6)
    expect(result[0].levelId).toBe(6)
    expect(result[5].nodes[0]).toEqual(expect.objectContaining({
      id: 'accimap:27',
      label: '物料控制失效',
      evidenceRefs: ['case:1:直接原因']
    }))
    expect(result[0].dataStatus).toBe('insufficient')
    expect(result[5].dataStatus).toBe('available')
  })
})
