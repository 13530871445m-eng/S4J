import { describe, expect, it } from 'vitest'

import { ACCIDENT_TYPE_DEFINITIONS } from '../../shared/config/scenarioAnalysisConfig.js'
import {
  ScenarioInputError,
  createQuestionId,
  normalizeScenarioText,
  normalizeTraceRequest,
  stableScenarioStringify
} from '../services/scenarioAnalysis/evidence.js'
import {
  getSupportedAccidentTypes,
  resolveAccidentType,
  selectCoveredCases
} from '../services/scenarioAnalysis/caseCoverage.js'

const cases = [
  { id: 'r-1', '事故类型': '反应釜爆燃', normalizedAccidentType: 'fire', accimapCauses: [27, 30] },
  { id: 'r-2', '事故类型': '粉尘爆炸', normalizedAccidentType: 'fire', accimapCauses: [28] },
  { id: 'r-3', '事故类型': '火灾', normalizedAccidentType: 'explosion', accimapCauses: [] },
  { id: 'r-4', '事故类型': '泄漏', normalizedAccidentType: 'explosion', accimapCauses: [29, '30'] }
]

describe('scenario evidence contracts', () => {
  it('normalizes text and resolves aliases in configured order from original accident fields', () => {
    expect(normalizeScenarioText('  反应　釜，；：  ')).toBe('反应 釜,;:')
    expect(resolveAccidentType('煤尘爆炸')).toEqual({ id: 'dust_explosion', label: '粉尘爆炸', aliases: ['粉尘爆炸', '煤尘爆炸'] })
    expect(resolveAccidentType('反应釜爆燃').id).toBe('explosion')
    expect(getSupportedAccidentTypes(cases)).toEqual([
      { id: 'dust_explosion', label: '粉尘爆炸' },
      { id: 'explosion', label: '爆炸' },
      { id: 'fire', label: '火灾' },
      { id: 'leak', label: '泄漏' }
    ])
  })

  it('selects covered cases with OR semantics using the original accident type field and reports insufficient annotations', () => {
    const covered = selectCoveredCases(cases, { observedAccidentTypes: ['explosion', 'leak'] })
    expect(covered.status).toBe('ok')
    expect(covered.matchedCaseIds).toEqual(['r-1', 'r-4'])
    expect(covered.annotatedCaseIds).toEqual(['r-1'])
    expect(covered.annotatedCases).toEqual([cases[0]])

    const reversedCoverage = selectCoveredCases([...cases].reverse(), { observedAccidentTypes: ['explosion', 'leak'] })
    expect(reversedCoverage).toEqual(covered)

    const insufficient = selectCoveredCases(cases, { observedAccidentTypes: ['fire'] })
    expect(insufficient.status).toBe('case_coverage_insufficient')
    expect(insufficient.matchedCaseIds).toEqual(['r-3'])
    expect(insufficient.annotatedCaseIds).toEqual([])
  })

  it('rejects empty and unsupported observed types, conflicts, and caps sorted answers', () => {
    const supportedTypes = ACCIDENT_TYPE_DEFINITIONS.map((item) => item.id)
    expect(() => normalizeTraceRequest({}, supportedTypes)).toThrow(new ScenarioInputError('empty_observed_types'))
    expect(() => normalizeTraceRequest({ observedAccidentTypes: ['unknown'] }, supportedTypes))
      .toThrow(new ScenarioInputError('unsupported_accident_type'))
    expect(() => normalizeTraceRequest({
      observedAccidentTypes: ['explosion'],
      answers: [{ questionId: 'q|a|x', answer: 'yes' }, { questionId: 'q|a|x', answer: 'no' }]
    }, supportedTypes)).toThrow(new ScenarioInputError('conflicting_answer'))

    const request = normalizeTraceRequest({
      observedAccidentTypes: ['leak', 'explosion', 'leak'],
      answers: [
        { questionId: 'q|b|2', answer: 'unknown' },
        { questionId: 'q|a|1', answer: 'yes' },
        { questionId: 'q|b|2', answer: 'unknown' },
        { questionId: 'q|c|3', answer: 'no' },
        { questionId: 'q|d|4', answer: 'yes' },
        { questionId: 'q|e|5', answer: 'no' },
        { questionId: 'q|f|6', answer: 'yes' }
      ]
    }, supportedTypes)
    expect(request.observedAccidentTypes).toEqual(['explosion', 'leak'])
    expect(request.answers).toEqual([
      { questionId: 'q|a|1', answer: 'yes' },
      { questionId: 'q|b|2', answer: 'unknown' },
      { questionId: 'q|c|3', answer: 'no' },
      { questionId: 'q|d|4', answer: 'yes' },
      { questionId: 'q|e|5', answer: 'no' }
    ])
  })

  it('canonicalizes a supported catalog label and alias to its stable type ID', () => {
    const supportedTypes = [{ id: 'explosion', label: '爆炸' }]
    const request = normalizeTraceRequest({ observedAccidentTypes: ['爆炸', '燃爆', 'explosion'] }, supportedTypes)
    expect(request.observedAccidentTypes).toEqual(['explosion'])
  })

  it('provides stable request identifiers and object serialization', () => {
    expect(createQuestionId('工艺设备', '反应釜 / A')).toBe('q|工艺设备|%E5%8F%8D%E5%BA%94%E9%87%9C%20%2F%20A')
    expect(stableScenarioStringify({ z: [2, { b: 1, a: true }], a: null }))
      .toBe(stableScenarioStringify({ a: null, z: [2, { a: true, b: 1 }] }))
  })
})
