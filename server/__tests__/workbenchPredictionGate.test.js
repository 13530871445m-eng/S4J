import { describe, expect, it } from 'vitest'
import {
  predictConsequences,
  wilsonInterval
} from '../services/workbench/consequencePredictionEngine.js'
import { evaluateOccurrenceRisk } from '../services/workbench/occurrenceRiskEngine.js'
import { validateConsequenceModel } from '../services/workbench/validationService.js'
import { buildForwardPredict } from '../forwardPredictService.js'
import { calculateEmpiricalConsequencePriority } from '../../src/services/prediction/empiricalConsequenceRisk.js'
import { ALGO_MODE_DEFAULT } from '../../shared/config/algorithmConfig.js'

const query = {
  id: 1,
  事故名称: '储罐阀门泄漏',
  事故类型: '泄漏',
  工艺设备: '储罐阀门',
  直接原因: '密封失效',
  间接原因: '检维修不到位',
  时间: '2019-01-01'
}

const accidents = [
  query,
  { id: 2, 事故名称: '阀门泄漏', 事故类型: '泄漏', 工艺设备: '储罐阀门', 直接原因: '垫片老化', 间接原因: '检维修不到位', 死亡人数: 0, 受伤人数: 1, 时间: '2020-01-01' },
  { id: 3, 事故名称: '管线泄漏中毒', 事故类型: '中毒', 工艺设备: '储罐阀门', 直接原因: '密封失效', 间接原因: '巡检不到位', 死亡人数: 1, 受伤人数: 2, 时间: '2021-01-01' },
  { id: 4, 事故名称: '储罐泄漏', 事故类型: '泄漏', 工艺设备: '储罐', 直接原因: '腐蚀穿孔', 间接原因: '检维修不到位', 死亡人数: 0, 受伤人数: 0, 时间: '2022-01-01' },
  { id: 5, 事故名称: '反应釜超温爆炸', 事故类型: '爆炸', 工艺设备: '反应釜', 直接原因: '温度失控', 间接原因: '联锁失效', 死亡人数: 2, 受伤人数: 4, 时间: '2023-01-01' }
]

describe('workbench consequence prediction and occurrence gate', () => {
  it('calculates a bounded Wilson interval', () => {
    expect(wilsonInterval(2, 4)).toEqual({ lower: 0.1500, upper: 0.8500, mean: 0.5 })
    expect(wilsonInterval(0, 0)).toEqual({ lower: 0, upper: 1, mean: 0 })
  })

  it('weights retrieved cases with an RRF kernel and keeps ranking scores out of the share', async () => {
    const corpus = [
      { id: '1', 事故名称: '查询事故', 事故类型: '泄漏' },
      { id: '2', 事故名称: '高分爆炸', 事故类型: '爆炸', 死亡人数: 2, 受伤人数: 1 },
      { id: '3', 事故名称: '低分泄漏', 事故类型: '泄漏', 死亡人数: 0, 受伤人数: 0 },
      { id: '4', 事故名称: '中分爆炸', 事故类型: '爆炸', 死亡人数: 1, 受伤人数: 3 }
    ]
    const result = await predictConsequences(corpus[0], {
      accidents: corpus,
      retrieval: {
        status: 'research',
        method: 'bm25+sbert+structured',
        scoreKind: 'ranking-score',
        items: [
          { id: '2', score: 0.95, rank: 1 },
          { id: '3', score: 0.05, rank: 2 },
          { id: '4', score: 0.2, rank: 3 }
        ],
        limitations: []
      }
    })
    const explosion = result.predictions.find((item) => item.accidentType === '爆炸')
    const leak = result.predictions.find((item) => item.accidentType === '泄漏')
    const w1 = 1 / 61
    const w2 = 1 / 62
    const w3 = 1 / 63
    const weightedExplosionShare = Number(((w1 + w3) / (w1 + w2 + w3)).toFixed(4))

    expect(result.method).toBe('retrieval-empirical-distribution')
    expect(result.sampleCount).toBe(3)
    expect(explosion.sampleCount).toBe(2)
    expect(explosion.empiricalShare).toBe(weightedExplosionShare)
    expect(explosion.intervalMethod).toBe('kish-wilson')
    expect(leak.empiricalShare).toBe(Number((w2 / (w1 + w2 + w3)).toFixed(4)))
    const rankingScoreWeightedShare = Number((((0.95 + 0.2) / (0.95 + 0.05 + 0.2))).toFixed(4))
    expect(explosion.empiricalShare).not.toBe(rankingScoreWeightedShare)
    expect(explosion.typicalCases).toEqual([
      expect.objectContaining({ id: '2', rankingScore: 0.95, scoreKind: 'ranking-score' }),
      expect.objectContaining({ id: '4', rankingScore: 0.2, scoreKind: 'ranking-score' })
    ])
  })

  it('returns empirical consequence shares instead of future occurrence probabilities', async () => {
    const result = await predictConsequences(query, { accidents, runPythonService: null })

    expect(result.status).toBe('research')
    expect(result.predictions.length).toBeGreaterThan(0)
    expect(result.predictions[0]).toEqual(expect.objectContaining({
      scoreKind: 'empirical-consequence-share',
      intervalMethod: 'kish-wilson',
      empiricalShare: expect.any(Number),
      shareInterval: expect.objectContaining({ lower: expect.any(Number), upper: expect.any(Number) }),
      evidenceRefs: expect.any(Array)
    }))
    expect(JSON.stringify(result)).not.toMatch(/未来发生概率|occurrenceProbability|API RP 581|\"probability\"/)
  })

  it('keeps equipment occurrence risk disabled without exposure data', () => {
    expect(evaluateOccurrenceRisk({ accidentCases: accidents })).toMatchObject({
      status: 'disabled',
      probability: null,
      missing: expect.arrayContaining([
        'normal-operation-samples',
        'exposure-duration',
        'prediction-window'
      ])
    })
  })

  it('estimates a Poisson occurrence probability only from explicit exposure inputs', () => {
    const result = evaluateOccurrenceRisk({
      accidentCases: accidents,
      normalOperationSamples: [{ at: '2026-01-01T00:00:00Z' }, { at: '2026-01-02T00:00:00Z' }],
      exposureDuration: 1000,
      timeUnit: 'hour',
      timestampedConditions: [{ at: '2026-01-01T01:00:00Z', pressure: 1.2 }],
      alarmHistory: [],
      maintenanceHistory: [],
      nearMissEvents: [{ at: '2026-01-01T08:00:00Z' }, { at: '2026-01-03T08:00:00Z' }],
      predictionWindow: '100h'
    })
    expect(result.status).toBe('research')
    expect(result.method).toBe('poisson-exposure-rate')
    expect(result.eventCount).toBe(2)
    expect(result.probability).toBeCloseTo(1 - Math.exp(-0.2), 5)
    expect(result.probabilityInterval.lower).toBeGreaterThanOrEqual(0)
    expect(result.probabilityInterval.upper).toBeGreaterThan(result.probability)
    expect(JSON.stringify(result)).not.toMatch(/accidentCases/)
  })

  it('does not invent a probability when the prediction window cannot be parsed', () => {
    const result = evaluateOccurrenceRisk({
      normalOperationSamples: [{ at: '2026-01-01T00:00:00Z' }],
      exposureDuration: 100,
      timestampedConditions: [{ at: '2026-01-01T01:00:00Z' }],
      alarmHistory: [],
      maintenanceHistory: [],
      nearMissEvents: [],
      predictionWindow: 'soon'
    })
    expect(result.status).toBe('disabled')
    expect(result.probability).toBeNull()
    expect(result.missing).toContain('prediction-window')
  })

  it('reports insufficient validation data instead of fixed match rates', async () => {
    const report = await validateConsequenceModel(accidents.slice(0, 5), async () => ({ predictions: [] }))
    expect(report).toMatchObject({
      status: 'data-insufficient',
      caseCount: 5,
      metrics: null
    })
  })

  it('keeps the legacy server entry point free of occurrence probability output', async () => {
    const result = await buildForwardPredict(query, {
      getAllAccidents: () => accidents,
      runPythonService: async () => { throw new Error('BN must not run') },
      enableBn: true
    })

    expect(result.predictions[0]).toHaveProperty('empiricalShare')
    expect(result).not.toHaveProperty('bnInference')
    expect(JSON.stringify(result)).not.toMatch(/accidentProbability|bnProbability|\"probability\"/)
  })

  it('uses a neutrally named descriptive priority helper instead of an API standard claim', () => {
    expect(calculateEmpiricalConsequencePriority({
      empiricalShare: 0.4,
      severityScore: 70,
      sampleCount: 8
    })).toMatchObject({
      scoreKind: 'descriptive-priority-score',
      priorityScore: expect.any(Number),
      priorityLevel: expect.any(String)
    })
    expect(ALGO_MODE_DEFAULT.predictionRisk).toBe('v3_empirical_consequence')
  })
})
