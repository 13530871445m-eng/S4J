import { describe, expect, it } from 'vitest'

import {
  buildAccimapNodePosteriorMap,
  computeAccimapBnInference,
  computeAccimapBnIntervention,
  buildSensorEvidenceFromPayload,
  findSimilarAccimapCases,
  summarizeAccimapValidation
} from '@shared/services/accimapInference.js'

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
    { num: 19, levelId: 3, label: '内部监督与风险控制差距', confidence: 0.7, source: 'manual' },
    { num: 24, levelId: 2, label: '违规操作', confidence: 0.75, source: 'manual' },
    { num: 29, levelId: 1, label: '设备故障', confidence: 0.9, source: 'manual' }
  ],
  ...overrides
})

describe('buildSensorEvidenceFromPayload', () => {
  it('maps temperature and pressure anomalies into BN evidence', () => {
    const evidence = buildSensorEvidenceFromPayload({
      temperature: 138,
      pressure: 2.6,
      gasLeak: true
    })

    expect(evidence.temperatureHigh).toBe(true)
    expect(evidence.pressureHigh).toBe(true)
    expect(evidence.materialLeak).toBe(true)
    expect(evidence.causeNums).toContain(27)
    expect(evidence.causeNums).toContain(30)
  })
})

describe('computeAccimapBnInference', () => {
  const accidents = [
    makeAccident(1),
    makeAccident(2, {
      事故类型: '火灾',
      accimapCauseRecords: [
        { num: 12, levelId: 4, label: '安全管理体系与意识薄弱', confidence: 0.7, source: 'manual' },
        { num: 18, levelId: 3, label: '管理决策与内部协调失误', confidence: 0.6, source: 'manual' },
        { num: 24, levelId: 2, label: '违规操作', confidence: 0.8, source: 'manual' },
        { num: 27, levelId: 1, label: '物料控制失效', confidence: 0.9, source: 'manual' }
      ]
    }),
    makeAccident(3, {
      accimapCauseRecords: [
        { num: 11, levelId: 4, label: '安全责任与管理落实差', confidence: 0.8, source: 'manual' },
        { num: 20, levelId: 3, label: '安全培训与文化发展不足', confidence: 0.65, source: 'manual' },
        { num: 26, levelId: 2, label: '操作不当', confidence: 0.7, source: 'manual' },
        { num: 29, levelId: 1, label: '设备故障', confidence: 0.85, source: 'manual' }
      ]
    })
  ]

  it('returns AcciMap-oriented posteriors and dominant paths', () => {
    const result = computeAccimapBnInference({
      accident: accidents[0],
      allAccidents: accidents,
      sensorEvidence: buildSensorEvidenceFromPayload({ temperature: 140, pressure: 2.5 })
    })

    expect(result.accidentProbability).toBeGreaterThan(0)
    expect(result.accidentProbability).toBeLessThanOrEqual(1)
    expect(result.nodePosteriors.length).toBeGreaterThan(0)
    expect(result.levelPosteriors.length).toBe(4)
    expect(result.dominantPaths.length).toBeGreaterThan(0)
    expect(result.dominantPaths[0].nodes[0].levelId).toBeGreaterThan(result.dominantPaths.at(-1)?.nodes.at(-1)?.levelId ?? 0)
    expect(result.evidenceUsed.causeNums).toContain(30)
  })

  it('raises equipment-level posterior when sensor evidence is present', () => {
    const withoutEvidence = computeAccimapBnInference({
      accident: accidents[0],
      allAccidents: accidents,
      sensorEvidence: {}
    })
    const withEvidence = computeAccimapBnInference({
      accident: accidents[0],
      allAccidents: accidents,
      sensorEvidence: buildSensorEvidenceFromPayload({ temperature: 150, pressure: 3.1 })
    })

    const noSensorLevel = withoutEvidence.levelPosteriors.find((item) => item.levelId === 1)
    const sensorLevel = withEvidence.levelPosteriors.find((item) => item.levelId === 1)

    expect(sensorLevel.posterior).toBeGreaterThan(noSensorLevel.posterior)
  })
})

describe('computeAccimapBnIntervention', () => {
  const accidents = [makeAccident(1), makeAccident(2)]

  it('estimates a lower risk after intervention', () => {
    const result = computeAccimapBnIntervention({
      accident: accidents[0],
      allAccidents: accidents,
      interventions: [
        { target: 'cause', causeNum: 29, state: 'controlled' },
        // v1.2（B6）：state 枚举统一英文，'improved' 已移除，改用 'controlled'
        { target: 'level', levelId: 4, state: 'controlled' }
      ]
    })

    expect(result.baselineRisk).toBeGreaterThan(result.intervenedRisk)
    expect(result.riskReduction).toBeGreaterThan(0)
    expect(result.nodeChanges.length).toBeGreaterThan(0)
    expect(result.recommendedActions.length).toBeGreaterThan(0)
  })
})

describe('findSimilarAccimapCases', () => {
  const accidents = [
    makeAccident(1),
    makeAccident(2, { 事故名称: '相似事故', accimapCauseRecords: makeAccident(1).accimapCauseRecords }),
    makeAccident(3, {
      事故名称: '差异事故',
      事故类型: '中毒',
      工艺设备: '储罐',
      accimapCauseRecords: [
        { num: 5, levelId: 6, label: '安全问责与监督缺位', confidence: 0.7, source: 'manual' },
        { num: 14, levelId: 4, label: '违规行为与安全监督松懈', confidence: 0.8, source: 'manual' },
        { num: 23, levelId: 2, label: '应急响应失败', confidence: 0.7, source: 'manual' },
        { num: 27, levelId: 1, label: '物料控制失效', confidence: 0.9, source: 'manual' }
      ]
    })
  ]

  it('returns similar cases ordered by graph similarity', () => {
    const result = findSimilarAccimapCases({
      accident: accidents[0],
      allAccidents: accidents,
      limit: 2
    })

    expect(result).toHaveLength(2)
    expect(result[0].accidentId).toBe(2)
    expect(result[0].similarityScore).toBeGreaterThan(result[1].similarityScore)
    expect(result[0].sharedCauseNums).toContain(29)
  })
})

describe('buildAccimapNodePosteriorMap', () => {
  it('creates a node-id keyed posterior map for AcciMap graph nodes', () => {
    const inference = computeAccimapBnInference({
      accident: makeAccident(1),
      allAccidents: [makeAccident(1), makeAccident(2)]
    })

    const result = buildAccimapNodePosteriorMap(inference)

    expect(result['accimap-level-4']).toBeDefined()
    expect(result['accimap-cause-29']).toBeDefined()
    expect(result['accimap-cause-29'].posterior).toBeGreaterThan(0)
  })
})

describe('summarizeAccimapValidation', () => {
  it('returns BN and GNN validation sections separately', () => {
    const accidents = [makeAccident(1), makeAccident(2), makeAccident(3)]
    const summary = summarizeAccimapValidation({
      accidents,
      gnnSimilarResults: [
        { queryCaseId: 1, topMatches: [{ accidentId: 2, similarityScore: 0.91 }] }
      ]
    })

    expect(summary.accimap.total).toBe(3)
    expect(summary.bn.averagePosterior).toBeGreaterThan(0)
    expect(summary.gnn.available).toBe(true)
    expect(summary.gnn.top1Average).toBeGreaterThan(0)
  })
})
