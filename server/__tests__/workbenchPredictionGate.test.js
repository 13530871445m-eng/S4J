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

  it('returns empirical consequence shares instead of future occurrence probabilities', async () => {
    const result = await predictConsequences(query, { accidents, runPythonService: null })

    expect(result.status).toBe('research')
    expect(result.predictions.length).toBeGreaterThan(0)
    expect(result.predictions[0]).toEqual(expect.objectContaining({
      scoreKind: 'empirical-consequence-share',
      intervalMethod: 'wilson',
      empiricalShare: expect.any(Number),
      shareInterval: expect.objectContaining({ lower: expect.any(Number), upper: expect.any(Number) }),
      evidenceRefs: expect.any(Array)
    }))
    expect(JSON.stringify(result)).not.toMatch(/未来发生概率|occurrenceProbability|API RP 581|\"probability\"/)
  })

  it('keeps equipment occurrence risk disabled without exposure data', () => {
    expect(evaluateOccurrenceRisk({ accidentCases: accidents })).toMatchObject({
      status: 'disabled',
      missing: expect.arrayContaining([
        'normal-operation-samples',
        'exposure-duration',
        'prediction-window'
      ])
    })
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
