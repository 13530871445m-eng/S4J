import { ACCIDENT_TYPE_DEFINITIONS } from '../../../shared/config/scenarioAnalysisConfig.js'

export class ScenarioInputError extends Error {
  constructor(code) {
    super(code)
    this.name = 'ScenarioInputError'
    this.code = code
  }
}

export function normalizeScenarioText(value) {
  if (value === null || value === undefined) return ''
  return String(value)
    .normalize('NFKC')
    .replace(/[，；：]/gu, (character) => ({ '，': ',', '；': ';', '：': ':' })[character])
    .trim()
    .replace(/\s+/gu, ' ')
}

function getSupportedTypeIds(supportedTypes) {
  return (Array.isArray(supportedTypes) ? supportedTypes : [])
    .map((type) => normalizeScenarioText(typeof type === 'string' ? type : type?.id))
    .filter(Boolean)
}

function resolveSupportedAccidentType(rawType, supportedIds) {
  const normalizedType = normalizeScenarioText(rawType)
  const definition = ACCIDENT_TYPE_DEFINITIONS.find((item) => item.id === normalizedType || item.label === normalizedType || item.aliases
    .some((alias) => normalizeScenarioText(alias) === normalizedType))
  return definition && supportedIds.includes(definition.id) ? definition.id : undefined
}

export function normalizeTraceRequest(payload, supportedTypes) {
  const observedTypes = Array.isArray(payload?.observedAccidentTypes) ? payload.observedAccidentTypes : []
  if (observedTypes.length === 0) throw new ScenarioInputError('empty_observed_types')

  const supportedIds = getSupportedTypeIds(supportedTypes)
  const selectedTypes = observedTypes.map((type) => resolveSupportedAccidentType(type, supportedIds))
  if (selectedTypes.some((type) => !type)) {
    throw new ScenarioInputError('unsupported_accident_type')
  }

  const byQuestionId = new Map()
  for (const answer of Array.isArray(payload?.answers) ? payload.answers : []) {
    const questionId = normalizeScenarioText(answer?.questionId)
    const answerValue = normalizeScenarioText(answer?.answer)
    if (!questionId || !['yes', 'no', 'unknown'].includes(answerValue)) continue
    const previous = byQuestionId.get(questionId)
    if (previous && previous.answer !== answerValue) throw new ScenarioInputError('conflicting_answer')
    if (!previous) byQuestionId.set(questionId, { questionId, answer: answerValue })
  }

  return {
    observedAccidentTypes: [...new Set(selectedTypes)].sort((left, right) => ACCIDENT_TYPE_DEFINITIONS.findIndex((item) => item.id === left) - ACCIDENT_TYPE_DEFINITIONS.findIndex((item) => item.id === right)),
    answers: [...byQuestionId.values()].sort((left, right) => left.questionId < right.questionId ? -1 : left.questionId > right.questionId ? 1 : 0).slice(0, 5)
  }
}

function sortForStableStringify(value) {
  if (Array.isArray(value)) return value.map(sortForStableStringify)
  if (value && typeof value === 'object') {
    return Object.keys(value).sort().reduce((sorted, key) => {
      sorted[key] = sortForStableStringify(value[key])
      return sorted
    }, {})
  }
  return value
}

export function stableScenarioStringify(value) {
  return JSON.stringify(sortForStableStringify(value))
}

export function createQuestionId(field, value) {
  return `q|${field}|${encodeURIComponent(value)}`
}
