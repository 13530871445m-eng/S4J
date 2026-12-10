import { describe, expect, it } from 'vitest'

import { evaluateBarrier } from '../services/scenarioAnalysis/barrierAssessment.js'
import { evaluateTrace } from '../services/scenarioAnalysis/reconstruction.js'

const accidents = [
  { id: '1', '事故类型': '爆炸', '运营阶段': '运行', '工艺设备': '反应釜', '工艺操作': '升温', '化工工艺': '氧化', accimapCauses: [11, 27] },
  { id: '2', '事故类型': '爆炸', '运营阶段': '运行', '工艺设备': '反应釜', '工艺操作': '升温', '化工工艺': '氧化', accimapCauses: [11, 27] },
  { id: '3', '事故类型': '爆炸', '运营阶段': '检维修', '工艺设备': '管线', '工艺操作': '动火', '化工工艺': '清洗', accimapCauses: [13, 29] },
  { id: '4', '事故类型': '爆炸', '运营阶段': '检维修', '工艺设备': '管线', '工艺操作': '动火', '化工工艺': '清洗', accimapCauses: [13, 29] }
]

describe('barrier assessment', () => {
  it('treats omitted barrier states as missing rather than normal', () => {
    const result = evaluateBarrier({ potentialAccidentType: '爆炸' })

    expect(result.healthScore).toBeNull()
    expect(result.confidence).toBe(0)
    expect(result.coverage).toMatchObject({ relevant: expect.any(Number), provided: 0, known: 0, missing: expect.any(Number) })
    expect(result.coverage.missing).toBe(result.coverage.relevant)
    expect(result.protectionGaps.length).toBeGreaterThan(0)
  })

  it('reduces confidence for unknown states and exposes failed barriers as weak', () => {
    const result = evaluateBarrier({
      potentialAccidentType: 'explosion',
      barrierStates: { alarm: 'unknown', interlock: 'failed', emergencyShutdown: 'normal' }
    })

    expect(result.coverage.unknown).toBe(1)
    expect(result.confidence).toBeLessThan(1)
    expect(result.weakBarriers).toContainEqual(expect.objectContaining({ barrierId: 'interlock', state: 'failed', score: 0 }))
    expect(result.protectionGaps.some((gap) => gap.barrierId === 'alarm' && gap.status === 'unknown')).toBe(true)
    expect(result.protectionGaps.some((gap) => gap.barrierId === 'interlock' && gap.status === 'failed')).toBe(true)
  })

  it('does not change trace results when a barrier evaluation is performed', () => {
    const input = { payload: { observedAccidentTypes: ['explosion'], answers: [] }, accidents }
    const before = evaluateTrace(input)

    evaluateBarrier({ potentialAccidentType: '爆炸', barrierStates: { alarm: 'degraded' } })

    expect(evaluateTrace(input)).toEqual(before)
  })
})
