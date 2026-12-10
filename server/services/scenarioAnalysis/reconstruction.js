import { ACCIMAP_LEVELS, SECONDARY_CAUSES } from '../../../shared/config/accimapLevels.js'
import { SCENARIO_ANALYSIS_CONFIG } from '../../../shared/config/scenarioAnalysisConfig.js'
import { getCaseFieldValue, getSupportedAccidentTypes, selectCoveredCases } from './caseCoverage.js'
import { normalizeTraceRequest, normalizeScenarioText } from './evidence.js'
import { filterCasesByAnswers, parseQuestionId, selectNextQuestion } from './questionSelection.js'

const causeByNum = new Map(SECONDARY_CAUSES.map((cause) => [cause.num, cause]))

function round(value, digits) {
  return Number(value.toFixed(digits))
}

function compareCaseIds(left, right) {
  const leftId = normalizeScenarioText(left?.id)
  const rightId = normalizeScenarioText(right?.id)
  const leftNumber = Number(leftId)
  const rightNumber = Number(rightId)
  const leftNumeric = leftId !== '' && Number.isFinite(leftNumber)
  const rightNumeric = rightId !== '' && Number.isFinite(rightNumber)
  if (leftNumeric && rightNumeric && leftNumber !== rightNumber) return leftNumber - rightNumber
  return leftId < rightId ? -1 : leftId > rightId ? 1 : 0
}

function getKnownCauseNums(caseItem) {
  return [...new Set((Array.isArray(caseItem?.accimapCauses) ? caseItem.accimapCauses : [])
    .filter((causeNum) => causeByNum.has(causeNum)))].sort((left, right) => left - right)
}

function scoreCase(caseItem, normalizedInput) {
  const nonUnknownAnswers = normalizedInput.answers.filter((answer) => answer.answer !== 'unknown')
  const matchingAnswerCount = nonUnknownAnswers.filter((answer) => {
    const question = parseQuestionId(answer.questionId)
    if (!question) return false
    const matches = getCaseFieldValue(caseItem, question.field) === question.value
    return answer.answer === 'yes' ? matches : !matches
  }).length
  const answerScore = nonUnknownAnswers.length === 0 ? 1 : matchingAnswerCount / nonUnknownAnswers.length
  const completeness = new Set(getKnownCauseNums(caseItem).map((causeNum) => causeByNum.get(causeNum).levelId)).size / ACCIMAP_LEVELS.length
  return round(0.55 + 0.25 * answerScore + 0.20 * completeness, 6)
}

function createCandidateChains(cases, normalizedInput) {
  const rankedCases = cases.map((caseItem) => ({ caseItem, score: scoreCase(caseItem, normalizedInput) }))
  rankedCases.sort((left, right) => right.score - left.score || compareCaseIds(left.caseItem, right.caseItem))

  const groups = new Map()
  for (const item of rankedCases) {
    const causeNums = getKnownCauseNums(item.caseItem)
    const signature = causeNums.join(',')
    if (!groups.has(signature)) groups.set(signature, { signature, causeNums, members: [] })
    groups.get(signature).members.push(item)
  }

  const candidateGroups = [...groups.values()].map((group) => ({
    ...group,
    confidence: round(group.members.reduce((sum, item) => sum + item.score, 0) / group.members.length, 6)
  })).sort((left, right) => right.confidence - left.confidence || (left.signature < right.signature ? -1 : left.signature > right.signature ? 1 : 0))
    .slice(0, SCENARIO_ANALYSIS_CONFIG.maxCandidateChains)

  return candidateGroups.map((group, index) => {
    const lowConfidence = group.confidence < SCENARIO_ANALYSIS_CONFIG.completeThreshold
    const displayThreshold = lowConfidence
      ? SCENARIO_ANALYSIS_CONFIG.fallbackNodeDisplayThreshold
      : SCENARIO_ANALYSIS_CONFIG.nodeDisplayThreshold
    const groupCases = group.members.map((item) => item.caseItem)
    const layers = ACCIMAP_LEVELS.map((level) => {
      const nodes = group.causeNums.map((causeNum) => {
        const cause = causeByNum.get(causeNum)
        if (cause.levelId !== level.id) return null
        const caseIds = groupCases.filter((caseItem) => getKnownCauseNums(caseItem).includes(causeNum))
          .sort(compareCaseIds).map((caseItem) => caseItem.id)
        const confidence = round(caseIds.length / groupCases.length, 6)
        if (confidence < displayThreshold) return null
        return {
          causeNum,
          label: cause.label,
          confidence,
          evidenceKind: 'case_supported',
          caseIds,
          basis: { caseIds, modelVersion: null, posterior: null }
        }
      }).filter(Boolean)
      return { levelId: level.id, levelLabel: level.label, nodes }
    })
    const matchedCaseIds = groupCases.slice().sort(compareCaseIds).map((caseItem) => caseItem.id)
    return {
      id: `chain-${index + 1}`,
      rank: index + 1,
      confidence: group.confidence,
      lowConfidence,
      support: { matchedCaseIds, matchedCaseCount: matchedCaseIds.length },
      layers
    }
  })
}

function createMeta(caseLibrarySignature, coverage, questionCount) {
  return {
    algorithmVersion: SCENARIO_ANALYSIS_CONFIG.algorithmVersion,
    caseLibrarySignature,
    matchedCaseCount: coverage.matchedCases.length,
    annotatedCaseCount: coverage.annotatedCases.length,
    questionCount
  }
}

export function evaluateTrace({ payload, accidents, caseLibrarySignature = 'test-library', now = () => Date.now() }) {
  void now
  const normalizedInput = normalizeTraceRequest(payload, getSupportedAccidentTypes(accidents))
  const coverage = selectCoveredCases(accidents, normalizedInput)
  const meta = createMeta(caseLibrarySignature, coverage, normalizedInput.answers.length)
  if (coverage.status === 'case_coverage_insufficient') {
    return { status: 'case_coverage_insufficient', normalizedInput, question: null, candidateChains: [], meta }
  }

  const candidateCases = filterCasesByAnswers(coverage.annotatedCases, normalizedInput.answers)
  const candidateChains = createCandidateChains(candidateCases, normalizedInput)
  const question = selectNextQuestion(coverage.annotatedCases, normalizedInput.answers)
  const topConfidence = candidateChains[0]?.confidence ?? 0

  if (normalizedInput.answers.length === 0 && question) {
    return { status: 'question', normalizedInput, question, candidateChains, meta }
  }
  if (topConfidence >= SCENARIO_ANALYSIS_CONFIG.completeThreshold) {
    return { status: 'complete', normalizedInput, question: null, candidateChains, meta }
  }
  if (normalizedInput.answers.length >= SCENARIO_ANALYSIS_CONFIG.maxQuestions && topConfidence >= SCENARIO_ANALYSIS_CONFIG.fallbackThreshold) {
    return { status: 'low_confidence_complete', normalizedInput, question: null, candidateChains, meta }
  }
  if (question) return { status: 'question', normalizedInput, question, candidateChains, meta }
  return { status: 'low_confidence_complete', normalizedInput, question: null, candidateChains, meta }
}
