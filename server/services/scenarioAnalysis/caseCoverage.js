import { ACCIDENT_TYPE_DEFINITIONS } from '../../../shared/config/scenarioAnalysisConfig.js'
import { normalizeScenarioText } from './evidence.js'

const CASE_FIELD_ALIASES = Object.freeze({
  operationStage: '运营阶段',
  equipment: '工艺设备',
  operation: '工艺操作',
  chemicalProcess: '化工工艺',
  accidentType: '事故类型'
})

export function getCaseFieldValue(caseItem, field) {
  if (!caseItem || !field) return undefined
  if (Object.hasOwn(caseItem, field)) return caseItem[field]
  return caseItem[CASE_FIELD_ALIASES[field]]
}

export function resolveAccidentType(rawType) {
  const normalizedType = normalizeScenarioText(rawType)
  if (!normalizedType) return undefined
  return ACCIDENT_TYPE_DEFINITIONS.find((definition) => (
    definition.id === normalizedType
    || normalizeScenarioText(definition.label) === normalizedType
    || definition.aliases.map(normalizeScenarioText).some((alias) => normalizedType.includes(alias))
  ))
}

export function getSupportedAccidentTypes(accidents) {
  const supportedIds = new Set((Array.isArray(accidents) ? accidents : [])
    .map((caseItem) => resolveAccidentType(getCaseFieldValue(caseItem, '事故类型'))?.id)
    .filter(Boolean))
  return ACCIDENT_TYPE_DEFINITIONS
    .filter((definition) => supportedIds.has(definition.id))
    .map(({ id, label }) => ({ id, label }))
}

function isAnnotatedCase(caseItem) {
  return Array.isArray(caseItem?.accimapCauses) && caseItem.accimapCauses.length > 0 && caseItem.accimapCauses
    .every((causeNum) => typeof causeNum === 'number' && Number.isFinite(causeNum))
}

function compareCaseIds(leftCase, rightCase) {
  const leftId = normalizeScenarioText(leftCase?.id)
  const rightId = normalizeScenarioText(rightCase?.id)
  const leftNumber = Number(leftId)
  const rightNumber = Number(rightId)
  const leftIsNumeric = leftId !== '' && Number.isFinite(leftNumber)
  const rightIsNumeric = rightId !== '' && Number.isFinite(rightNumber)
  if (leftIsNumeric && rightIsNumeric && leftNumber !== rightNumber) return leftNumber - rightNumber
  return leftId < rightId ? -1 : leftId > rightId ? 1 : 0
}

export function selectCoveredCases(accidents, normalizedInput) {
  const selectedTypes = new Set(normalizedInput?.observedAccidentTypes || [])
  const matchedCases = (Array.isArray(accidents) ? accidents : []).filter((caseItem) => {
    const type = resolveAccidentType(getCaseFieldValue(caseItem, '事故类型'))
    return type && selectedTypes.has(type.id)
  }).sort(compareCaseIds)
  const annotatedCases = matchedCases.filter(isAnnotatedCase)
  return {
    status: annotatedCases.length === 0 ? 'case_coverage_insufficient' : 'ok',
    matchedCases,
    annotatedCases,
    matchedCaseIds: matchedCases.map((caseItem) => caseItem.id),
    annotatedCaseIds: annotatedCases.map((caseItem) => caseItem.id)
  }
}
