import { describe, expect, it } from 'vitest'

import { ACCIMAP_LEVELS } from '../../shared/config/accimapLevels.js'
import { DEMO_SCENARIO_CATALOG } from '../../shared/config/demoScenarioCatalog.js'
import { createQuestionId } from '../services/scenarioAnalysis/evidence.js'
import { evaluateTrace } from '../services/scenarioAnalysis/reconstruction.js'

const accidents = [
  { id: '1', '事故类型': '爆炸', '运营阶段': '运行', '工艺设备': '反应釜', '工艺操作': '升温', '化工工艺': '氧化', accimapCauses: [11, 27] },
  { id: '2', '事故类型': '爆炸', '运营阶段': '运行', '工艺设备': '反应釜', '工艺操作': '升温', '化工工艺': '氧化', accimapCauses: [11, 27] },
  { id: '3', '事故类型': '爆炸', '运营阶段': '运行', '工艺设备': '储罐', '工艺操作': '输送', '化工工艺': '储运', accimapCauses: [12, 28] },
  { id: '4', '事故类型': '爆炸', '运营阶段': '运行', '工艺设备': '储罐', '工艺操作': '输送', '化工工艺': '储运', accimapCauses: [12, 28] },
  { id: '5', '事故类型': '爆炸', '运营阶段': '检维修', '工艺设备': '管线', '工艺操作': '动火', '化工工艺': '清洗', accimapCauses: [13, 29] },
  { id: '6', '事故类型': '爆炸', '运营阶段': '检维修', '工艺设备': '管线', '工艺操作': '动火', '化工工艺': '清洗', accimapCauses: [13, 29] }
]

describe('scenario reconstruction', () => {
  it('accepts catalog context labels as trace evidence and canonicalizes them to supported types', () => {
    const catalogScenario = DEMO_SCENARIO_CATALOG.find((scenario) => scenario.id === 'reactor-overpressure')
    const result = evaluateTrace({
      payload: { observedAccidentTypes: catalogScenario.context.potentialAccidentTypes, answers: [] },
      accidents
    })

    expect(result.status).toBe('question')
    expect(result.normalizedInput.observedAccidentTypes).toEqual(['explosion'])
  })

  it('asks a discriminating question before any answer is supplied', () => {
    const result = evaluateTrace({ payload: { observedAccidentTypes: ['explosion'], answers: [] }, accidents })

    expect(result.status).toBe('question')
    expect(result.question).toMatchObject({ id: expect.any(String), choices: ['yes', 'no', 'unknown'] })
    expect(result.candidateChains).toHaveLength(3)
  })

  it('returns ranked, evidence-bound chains with every AcciMap level after a constrained answer', () => {
    const result = evaluateTrace({
      payload: {
        observedAccidentTypes: ['explosion'],
        answers: [{ questionId: createQuestionId('运营阶段', '运行'), answer: 'yes' }]
      },
      accidents,
      caseLibrarySignature: 'fixture-library'
    })

    expect(result.status).toBe('complete')
    expect(result.meta).toMatchObject({ caseLibrarySignature: 'fixture-library', matchedCaseCount: 6, annotatedCaseCount: 6 })
    expect(result.candidateChains).toHaveLength(2)
    expect(result.candidateChains.map((chain) => chain.rank)).toEqual([1, 2])
    expect(result.candidateChains[0].confidence).toBeGreaterThanOrEqual(result.candidateChains[1].confidence)

    for (const chain of result.candidateChains) {
      expect(chain.layers.map((layer) => layer.levelId)).toEqual(ACCIMAP_LEVELS.map((level) => level.id))
      expect(chain.layers).toHaveLength(6)
      for (const node of chain.layers.flatMap((layer) => layer.nodes)) {
        expect(node.confidence).toBeGreaterThanOrEqual(0.5)
        expect(node.evidenceKind).toBe('case_supported')
        expect(node.basis).toEqual({ caseIds: node.caseIds, modelVersion: null, posterior: null })
        expect(node.caseIds.length).toBeGreaterThan(0)
      }
    }
  })

  it('awards a full answer score when every non-unknown answer matches the top case', () => {
    const result = evaluateTrace({
      payload: {
        observedAccidentTypes: ['explosion'],
        answers: [
          { questionId: createQuestionId('运营阶段', '运行'), answer: 'yes' },
          { questionId: createQuestionId('工艺设备', '反应釜'), answer: 'yes' }
        ]
      },
      accidents
    })

    expect(result.candidateChains[0].confidence).toBe(0.866667)
  })
})
