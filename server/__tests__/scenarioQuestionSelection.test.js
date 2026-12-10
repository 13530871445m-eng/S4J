import { describe, expect, it } from 'vitest'

import {
  QUESTION_FIELDS,
  filterCasesByAnswers,
  parseQuestionId,
  selectNextQuestion
} from '../services/scenarioAnalysis/questionSelection.js'
import { createQuestionId } from '../services/scenarioAnalysis/evidence.js'

const cases = [
  { id: '1', '工艺设备': '反应釜', '工艺操作': '升温', '运营阶段': '运行', '化工工艺': '氧化' },
  { id: '2', '工艺设备': '反应釜', '工艺操作': '升温', '运营阶段': '运行', '化工工艺': '氧化' },
  { id: '3', '工艺设备': '反应釜', '工艺操作': '升温', '运营阶段': '运行', '化工工艺': '氧化' },
  { id: '4', '工艺设备': '储罐', '工艺操作': '升温', '运营阶段': '运行', '化工工艺': '氧化' },
  { id: '5', '工艺设备': '储罐', '工艺操作': '升温', '运营阶段': '运行', '化工工艺': '氧化' },
  { id: '6', '工艺设备': '储罐', '工艺操作': '升温', '运营阶段': '运行', '化工工艺': '氧化' }
]

describe('scenario question selection', () => {
  it('exposes the exact selectable fields and filters yes, no, and unknown answers', () => {
    expect(QUESTION_FIELDS).toEqual({
      operationStage: '运营阶段', equipment: '工艺设备', operation: '工艺操作', chemicalProcess: '化工工艺'
    })
    const id = createQuestionId('工艺设备', '反应釜')
    expect(filterCasesByAnswers(cases, [{ questionId: id, answer: 'yes' }]).map((item) => item.id)).toEqual(['1', '2', '3'])
    expect(filterCasesByAnswers(cases, [{ questionId: id, answer: 'no' }]).map((item) => item.id)).toEqual(['4', '5', '6'])
    expect(filterCasesByAnswers(cases, [{ questionId: id, answer: 'unknown' }])).toEqual(cases)
  })

  it('selects the meaningful highest-entropy split and excludes an answered question', () => {
    const selected = selectNextQuestion(cases, [])
    expect(selected).toEqual({
      id: createQuestionId('工艺设备', '储罐'),
      field: '工艺设备',
      value: '储罐',
      prompt: '工艺设备是否为“储罐”？',
      choices: ['yes', 'no', 'unknown'],
      supportCount: 3
    })
    expect(selectNextQuestion(cases, [{ questionId: selected.id, answer: 'unknown' }])).toEqual({
      id: createQuestionId('工艺设备', '反应釜'),
      field: '工艺设备',
      value: '反应釜',
      prompt: '工艺设备是否为“反应釜”？',
      choices: ['yes', 'no', 'unknown'],
      supportCount: 3
    })
  })

  it('parses only valid encoded question identifiers and returns null without a meaningful split', () => {
    expect(parseQuestionId(createQuestionId('工艺设备', '反应釜'))).toEqual({ field: '工艺设备', value: '反应釜' })
    expect(parseQuestionId('q|工艺设备')).toBeNull()
    expect(parseQuestionId('not-a-question')).toBeNull()
    expect(selectNextQuestion(cases.slice(0, 3), [])).toBeNull()
  })
})
