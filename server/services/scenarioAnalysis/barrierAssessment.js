import { getCauseByNum } from '../../../shared/config/accimapLevels.js'
import { SAFETY_BARRIER_CATALOG } from '../../../shared/config/safetyBarrierCatalog.js'
import { ACCIDENT_TYPE_DEFINITIONS } from '../../../shared/config/scenarioAnalysisConfig.js'
import { resolveAccidentType } from './caseCoverage.js'
import { normalizeScenarioText } from './evidence.js'

const STATE_SCORES = Object.freeze({ normal: 1, degraded: 0.55, failed: 0, unknown: null })

function round(value) {
  return Number(value.toFixed(3))
}

function getState(barrierStates, barrierId) {
  const state = barrierStates?.[barrierId]
  return Object.hasOwn(STATE_SCORES, state) ? state : undefined
}

function getExplanation(barrier, cause, status) {
  const stateLabel = { missing: '缺失', unknown: '未知', degraded: '降级', failed: '失效' }[status]
  return `${barrier.name}状态为${stateLabel}，对“${cause.label}”的防护存在缺口。`
}

export function evaluateBarrier({ potentialAccidentType, barrierStates = {} }) {
  const type = resolveAccidentType(potentialAccidentType) || ACCIDENT_TYPE_DEFINITIONS
    .find((definition) => definition.id === normalizeScenarioText(potentialAccidentType))
  const relevantBarriers = SAFETY_BARRIER_CATALOG.filter((barrier) => type && barrier.coveredAccidentTypes.includes(type.id))
  let provided = 0
  let known = 0
  let unknown = 0
  let weightedScore = 0
  let knownWeight = 0
  const weakBarriers = []
  const protectionGaps = []

  for (const barrier of relevantBarriers) {
    const state = getState(barrierStates, barrier.id)
    const status = state === undefined ? 'missing' : state
    if (state !== undefined) provided += 1
    if (state === 'unknown') unknown += 1
    if (state === 'normal' || state === 'degraded' || state === 'failed') {
      known += 1
      const score = STATE_SCORES[state]
      weightedScore += score * barrier.weight
      knownWeight += barrier.weight
      if (state === 'degraded' || state === 'failed') {
        weakBarriers.push({ barrierId: barrier.id, name: barrier.name, state, score, weight: barrier.weight })
      }
    }
    if (status !== 'normal') {
      for (const causeNum of barrier.protectedCauseNums) {
        const cause = getCauseByNum(causeNum)
        protectionGaps.push({
          barrierId: barrier.id,
          causeNum,
          levelId: cause.levelId,
          status,
          explanation: getExplanation(barrier, cause, status)
        })
      }
    }
  }

  const relevant = relevantBarriers.length
  return {
    healthScore: knownWeight === 0 ? null : round(weightedScore / knownWeight),
    confidence: relevant === 0 ? 0 : round(known / relevant),
    coverage: { relevant, provided, known, unknown, missing: relevant - provided },
    weakBarriers,
    protectionGaps
  }
}
