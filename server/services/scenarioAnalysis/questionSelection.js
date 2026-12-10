import { getCaseFieldValue } from './caseCoverage.js'
import { createQuestionId } from './evidence.js'

export const QUESTION_FIELDS = Object.freeze({
  operationStage: '运营阶段',
  equipment: '工艺设备',
  operation: '工艺操作',
  chemicalProcess: '化工工艺'
})

export function parseQuestionId(questionId) {
  if (typeof questionId !== 'string') return null
  const parts = questionId.split('|')
  if (parts.length !== 3 || parts[0] !== 'q' || !parts[1] || !parts[2]) return null
  try {
    return { field: parts[1], value: decodeURIComponent(parts[2]) }
  } catch {
    return null
  }
}

export function filterCasesByAnswers(cases, answers) {
  return (Array.isArray(cases) ? cases : []).filter((caseItem) => (Array.isArray(answers) ? answers : []).every((answer) => {
    if (answer?.answer === 'unknown') return true
    const question = parseQuestionId(answer?.questionId)
    if (!question || !['yes', 'no'].includes(answer.answer)) return true
    const matches = getCaseFieldValue(caseItem, question.field) === question.value
    return answer.answer === 'yes' ? matches : !matches
  }))
}

function binaryEntropy(probability) {
  return -probability * Math.log2(probability) - (1 - probability) * Math.log2(1 - probability)
}

export function selectNextQuestion(cases, answers) {
  const filteredCases = filterCasesByAnswers(cases, answers)
  const answeredIds = new Set((Array.isArray(answers) ? answers : []).map((answer) => answer?.questionId))
  const candidates = []

  for (const field of Object.values(QUESTION_FIELDS)) {
    const values = [...new Set(filteredCases.map((caseItem) => getCaseFieldValue(caseItem, field)).filter((value) => value !== undefined && value !== null && value !== ''))]
    for (const value of values) {
      const id = createQuestionId(field, value)
      if (answeredIds.has(id)) continue
      const supportCount = filteredCases.filter((caseItem) => getCaseFieldValue(caseItem, field) === value).length
      const nonMatchingCount = filteredCases.length - supportCount
      if (supportCount < 2 || nonMatchingCount < 2) continue
      candidates.push({ id, field, value, entropy: binaryEntropy(supportCount / filteredCases.length), supportCount })
    }
  }

  candidates.sort((left, right) => {
    if (right.entropy !== left.entropy) return right.entropy - left.entropy
    if (right.supportCount !== left.supportCount) return right.supportCount - left.supportCount
    const leftKey = `${left.field}\u0000${left.value}`
    const rightKey = `${right.field}\u0000${right.value}`
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0
  })
  const candidate = candidates[0]
  if (!candidate) return null
  return {
    id: candidate.id,
    field: candidate.field,
    value: candidate.value,
    prompt: `${candidate.field}是否为“${candidate.value}”？`,
    choices: ['yes', 'no', 'unknown'],
    supportCount: candidate.supportCount
  }
}
