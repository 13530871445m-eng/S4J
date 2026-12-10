import { describe, expect, it } from 'vitest'

import { evaluateWarning } from '../services/scenarioAnalysis/warningPrediction.js'

const accidents = [
  { id: '1', '事故类型': '爆炸', '运营阶段': '运行', '工艺设备': '反应釜', '工艺操作': '升温', '化工工艺': '氧化', accimapCauses: [11, 27] },
  { id: '2', '事故类型': '爆炸', '运营阶段': '运行', '工艺设备': '反应釜', '工艺操作': '升温', '化工工艺': '氧化', accimapCauses: [11, 27] },
  { id: '3', '事故类型': '爆炸', '运营阶段': '运行', '工艺设备': '储罐', '工艺操作': '输送', '化工工艺': '储运', accimapCauses: [12, 28] },
  { id: '4', '事故类型': '爆炸', '运营阶段': '运行', '工艺设备': '储罐', '工艺操作': '输送', '化工工艺': '储运', accimapCauses: [12, 28] }
]

const normalPayload = {
  scenarioId: 'reactor-overpressure',
  snapshot: { sensors: [{ sensorId: 'reactor-pressure', status: 'normal' }, { sensorId: 'reactor-temperature', status: 'normal' }] },
  context: { potentialAccidentTypes: ['爆炸'] }
}

describe('warning prediction', () => {
  it('returns normal when every valid sensor sample is normal', () => {
    expect(evaluateWarning({ payload: normalPayload, accidents, caseLibrarySignature: 'warning-fixture' }))
      .toEqual({ status: 'normal', candidateChains: [] })
  })

  it('reports insufficient evidence when explicit abnormal potential types have no coverage', () => {
    const result = evaluateWarning({
      payload: {
        ...normalPayload,
        snapshot: { sensors: [{ sensorId: 'reactor-pressure', status: 'warning' }] },
        context: { potentialAccidentTypes: ['泄漏'] }
      },
      accidents
    })

    expect(result).toEqual({ status: 'abnormal_insufficient_evidence', candidateChains: [] })
  })

  it('predicts only from explicit covered potential types and marks visible evidence as inferred', () => {
    const result = evaluateWarning({
      payload: {
        ...normalPayload,
        snapshot: { sensors: [{ sensorId: 'reactor-pressure', status: 'critical' }] }
      },
      accidents,
      caseLibrarySignature: 'warning-fixture'
    })

    expect(result.status).toBe('prediction')
    expect(result.meta).toMatchObject({ caseLibrarySignature: 'warning-fixture', observedSensorIds: ['reactor-pressure'] })
    expect(result.candidateChains.length).toBeGreaterThan(0)
    for (const node of result.candidateChains.flatMap((chain) => chain.layers).flatMap((layer) => layer.nodes)) {
      expect(node.evidenceKind).toBe('inferred')
      expect(node.caseIds.length).toBeGreaterThan(0)
    }
  })
})
