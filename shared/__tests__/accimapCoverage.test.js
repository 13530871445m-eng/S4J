import { describe, expect, it } from 'vitest'
import { accimapLayerIds, countAccimapLayers, hasCompleteAccimapCoverage } from '../services/accimapCoverage.js'

describe('AcciMap layer coverage', () => {
  it('counts unique layers from cause codes rather than the number of codes', () => {
    const accident = { accimapCauses: [27, 28, 29, 30] }
    expect(countAccimapLayers(accident)).toBe(1)
    expect(hasCompleteAccimapCoverage(accident)).toBe(false)
  })

  it('treats four distinct layers as complete coverage', () => {
    const accident = { accimapCauses: [1, 7, 11, 18] }
    expect([...accimapLayerIds(accident)].sort((a, b) => a - b)).toEqual([3, 4, 5, 6])
    expect(countAccimapLayers(accident)).toBe(4)
    expect(hasCompleteAccimapCoverage(accident)).toBe(true)
  })

  it('prefers cause records and maps missing levelId from the cause number', () => {
    const accident = {
      accimapCauses: [27, 28, 29, 30],
      accimapCauseRecords: [
        { num: 1, levelId: 6 },
        { num: 7 },
        { num: 11, levelId: 4 },
        { num: 18, levelId: 3 }
      ]
    }
    expect(countAccimapLayers(accident)).toBe(4)
  })
})
