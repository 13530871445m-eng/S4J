import { createHash } from 'node:crypto'
import { bootstrapInterval } from '../../../validation/metrics/bootstrap.js'

export const SPECIAL_GAS_METRIC_KEYS = Object.freeze([
  'releaseAnalyticRelativeErrorMax',
  'massBalanceRelativeResidualMax',
  'thresholdCrossingMaeSeconds',
  'interlockSequenceExactMatchRate',
  'fmeaMacroF1',
  'hazopMacroF1',
  'lopaIndependenceViolationRecall',
  'evidenceCompletenessRate',
  'unsupportedConclusionRateMax'
])

export const DEFAULT_SPECIAL_GAS_VALIDATION_THRESHOLDS = Object.freeze({
  releaseAnalyticRelativeErrorMax: 0.01,
  massBalanceRelativeResidualMax: 0.005,
  thresholdCrossingMaeSeconds: 1,
  interlockSequenceExactMatchRate: 1,
  fmeaMacroF1: 0.8,
  hazopMacroF1: 0.75,
  lopaIndependenceViolationRecall: 1,
  evidenceCompletenessRate: 0.95,
  unsupportedConclusionRateMax: 0.05
})

const MAX_METRICS = new Set([
  'releaseAnalyticRelativeErrorMax',
  'massBalanceRelativeResidualMax',
  'unsupportedConclusionRateMax'
])

const LOWER_IS_BETTER_METRICS = new Set([
  'releaseAnalyticRelativeErrorMax',
  'massBalanceRelativeResidualMax',
  'thresholdCrossingMaeSeconds',
  'unsupportedConclusionRateMax'
])

function finiteNumber(value) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}

function firstFinite(...values) {
  for (const value of values) {
    const number = finiteNumber(value)
    if (number !== null) return number
  }
  return null
}

function firstArray(...values) {
  return values.find(Array.isArray) || null
}

function numericSeries(value) {
  if (Array.isArray(value)) return value.map(finiteNumber).filter((item) => item !== null)
  const number = finiteNumber(value)
  return number === null ? [] : [number]
}

function unwrapOutput(output) {
  if (output && typeof output === 'object' && output.result && typeof output.result === 'object') return output.result
  return output && typeof output === 'object' ? output : {}
}

function relativeError(referenceValue, actualValue) {
  if (referenceValue === null || actualValue === null) return null
  const denominator = Math.abs(referenceValue) > Number.EPSILON
    ? Math.abs(referenceValue)
    : Math.max(Math.abs(actualValue), 1)
  return Math.abs(actualValue - referenceValue) / denominator
}

function releaseMetric(reference, actual) {
  const expected = firstFinite(
    reference?.release?.massFlowKgS,
    reference?.release?.analyticMassFlowKgS,
    reference?.release?.expectedMassFlowKgS,
    reference?.analyticMassFlowKgS,
    reference?.expectedMassFlowKgS
  )
  const observed = firstFinite(
    actual?.release?.massFlowKgS,
    actual?.release?.analyticMassFlowKgS,
    actual?.release?.expectedMassFlowKgS,
    actual?.massFlowKgS
  )
  return relativeError(expected, observed)
}

function massBalanceMetric(reference, actual) {
  const concentration = actual?.concentration || actual?.massBalance || {}
  let residuals = numericSeries(firstArray(
    concentration.massBalanceResidualKg,
    concentration.massBalanceResidual,
    actual?.massBalanceResidualKg
  ))
  if (residuals.length === 0) {
    const released = numericSeries(firstArray(concentration.releasedMassKg, actual?.releasedMassKg))
    const exhausted = numericSeries(firstArray(concentration.exhaustedMassKg, actual?.exhaustedMassKg))
    const inventory = numericSeries(firstArray(concentration.inventoryMassKg, actual?.inventoryMassKg))
    const length = Math.max(released.length, exhausted.length, inventory.length)
    residuals = Array.from({ length }, (_, index) => (
      (released[index] || 0) - (exhausted[index] || 0) - (inventory[index] || 0)
    ))
  }
  if (residuals.length === 0) return null

  const released = numericSeries(firstArray(
    concentration.releasedMassKg,
    actual?.releasedMassKg,
    reference?.concentration?.releasedMassKg,
    reference?.releasedMassKg
  ))
  const scale = Math.max(...released.map((value) => Math.abs(value)), 1)
  return Math.max(...residuals.map((value, index) => Math.abs(value) / Math.max(Math.abs(released[index] ?? scale), Number.EPSILON)))
}

function crossingTime(item) {
  if (typeof item === 'number') return item
  return firstFinite(item?.timeSeconds, item?.time, item?.timestampSeconds, item?.crossingTimeSeconds)
}

function crossingKey(item, index) {
  if (!item || typeof item !== 'object') return String(index)
  return String(item.threshold ?? item.thresholdId ?? item.id ?? item.name ?? index)
}

function thresholdCrossingMetric(reference, actual) {
  const expected = firstArray(
    reference?.thresholdCrossings,
    reference?.consequence?.thresholdCrossings,
    reference?.concentration?.thresholdCrossings
  )
  const observed = firstArray(
    actual?.thresholdCrossings,
    actual?.consequence?.thresholdCrossings,
    actual?.concentration?.thresholdCrossings
  )
  if (!expected && !observed) return 0
  if (!expected || !observed) return null
  if (expected.length === 0) {
    const anyCrossed = observed.some((item) => item?.crossed === true || crossingTime(item) !== null)
    return anyCrossed ? null : 0
  }
  const observedByKey = new Map(observed.map((item, index) => [crossingKey(item, index), item]))
  const errors = []
  for (const [index, item] of expected.entries()) {
    const counterpart = observedByKey.get(crossingKey(item, index))
    if (!counterpart) return null
    const left = crossingTime(item)
    const right = crossingTime(counterpart)
    if (left === null && right === null) {
      errors.push(0)
      continue
    }
    if (left === null || right === null) return null
    errors.push(Math.abs(right - left))
  }
  return errors.length === 0 ? 0 : errors.reduce((sum, value) => sum + value, 0) / errors.length
}

function eventToken(item) {
  if (item === null || item === undefined) return ''
  if (typeof item !== 'object') return String(item)
  return String(item.kind ?? item.type ?? item.state ?? item.event ?? item.name ?? JSON.stringify(item))
}

function interlockSequence(source) {
  return firstArray(source?.events, source?.sequence, source?.states, source?.interlockEvents)
}

function interlockMetric(reference, actual) {
  const expected = interlockSequence(reference?.interlock || reference)
  const observed = interlockSequence(actual?.interlock || actual)
  if (!expected && !observed) return 0
  if (!expected || !observed) return 0
  const left = expected.map(eventToken)
  const right = observed.map(eventToken)
  return left.length === right.length && left.every((value, index) => value === right[index]) ? 1 : 0
}

function labels(source, kind) {
  if (!source || typeof source !== 'object') return null
  const value = kind === 'fmea'
    ? firstArray(source.labels, source.failureModes, source.rows, source.items)
    : firstArray(source.labels, source.deviations, source.rows, source.items)
  if (!value) return null
  const result = []
  for (const item of value) {
    const label = typeof item === 'object'
      ? (kind === 'fmea'
        ? item.failureMode ?? item.label ?? item.name ?? item.component ?? item.id
        : item.deviation ?? item.label ?? item.name ?? item.parameter ?? item.id)
      : item
    const normalized = String(label ?? '').trim()
    if (normalized && !result.includes(normalized)) result.push(normalized)
  }
  return result
}

function macroF1(referenceLabels, actualLabels) {
  if (!referenceLabels || !actualLabels) return null
  if (referenceLabels.length === 0 && actualLabels.length === 0) return 1
  const expected = new Set(referenceLabels)
  const observed = new Set(actualLabels)
  const universe = new Set([...expected, ...observed])
  const values = [...universe].map((label) => {
    const truePositive = expected.has(label) && observed.has(label) ? 1 : 0
    const falsePositive = !expected.has(label) && observed.has(label) ? 1 : 0
    const falseNegative = expected.has(label) && !observed.has(label) ? 1 : 0
    const precision = truePositive + falsePositive === 0 ? 0 : truePositive / (truePositive + falsePositive)
    const recall = truePositive + falseNegative === 0 ? 0 : truePositive / (truePositive + falseNegative)
    return precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall)
  })
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function lopaViolations(source) {
  if (!source || typeof source !== 'object') return null
  return firstArray(source.independenceViolations, source.violations, source.independenceViolationIds, source.invalidIndependenceGroups)
}

function lopaMetric(reference, actual) {
  const expected = lopaViolations(reference?.lopa || reference)
  const observed = lopaViolations(actual?.lopa || actual)
  if (!expected || !observed) return null
  if (expected.length === 0) return observed.length === 0 ? 1 : 0
  const observedKeys = new Set()
  for (const item of observed) {
    observedKeys.add(JSON.stringify(item))
    if (item && typeof item === 'object' && item.group) {
      observedKeys.add(JSON.stringify(String(item.group)))
    }
  }
  const matched = expected.filter((item) => {
    if (observedKeys.has(JSON.stringify(item))) return true
    if (item && typeof item === 'object' && item.group) {
      return observedKeys.has(JSON.stringify(String(item.group)))
    }
    return false
  }).length
  return matched / expected.length
}

function evidenceKey(item) {
  if (!item || typeof item !== 'object') return String(item ?? '')
  if (item.sourceRef || item.sourceLocator) return `${String(item.sourceRef || '')}\u0000${String(item.sourceLocator || '')}`
  return String(item.id ?? item.section ?? item.name ?? '')
}

function validEvidence(item) {
  if (!item || typeof item !== 'object') return Boolean(String(item ?? '').trim())
  return Boolean(String(item.sourceRef || '').trim() && String(item.sourceLocator || '').trim())
}

function evidenceValues(source, required = false) {
  if (!source || typeof source !== 'object') return null
  const evidence = source.evidence || {}
  return firstArray(
    required ? evidence.required : evidence.provided,
    required ? source.requiredEvidence : source.providedEvidence,
    required ? source.requiredEvidenceRefs : source.evidenceRefs
  )
}

function evidenceCompletenessMetric(reference, actual) {
  const required = evidenceValues(reference, true)
  if (!required || required.length === 0) return 1
  const provided = evidenceValues(actual, false) || []
  const providedKeys = new Set(provided.filter(validEvidence).map(evidenceKey).filter(Boolean))
  const matched = required.filter((item) => validEvidence(item) && providedKeys.has(evidenceKey(item))).length
  return matched / required.length
}

function conclusions(source) {
  return firstArray(source?.conclusions, source?.formalConclusions, source?.claims) || []
}

function unsupportedConclusionMetric(actual) {
  const items = conclusions(actual)
  if (items.length === 0) return 0
  const unsupported = items.filter((item) => {
    const refs = item && typeof item === 'object' ? item.evidenceRefs ?? item.evidence ?? item.sourceRefs : null
    return !Array.isArray(refs) || refs.length === 0
  }).length
  return unsupported / items.length
}

export function computeSpecialGasCaseMetrics(reference = {}, actualOutput = {}) {
  const actual = unwrapOutput(actualOutput)
  const result = {
    caseId: String(actual.caseId ?? reference.caseId ?? ''),
    releaseAnalyticRelativeErrorMax: releaseMetric(reference, actual),
    massBalanceRelativeResidualMax: massBalanceMetric(reference, actual),
    thresholdCrossingMaeSeconds: thresholdCrossingMetric(reference, actual),
    interlockSequenceExactMatchRate: interlockMetric(reference, actual),
    fmeaMacroF1: macroF1(labels(reference.fmea, 'fmea'), labels(actual.fmea, 'fmea')),
    hazopMacroF1: macroF1(labels(reference.hazop, 'hazop'), labels(actual.hazop, 'hazop')),
    lopaIndependenceViolationRecall: lopaMetric(reference, actual),
    evidenceCompletenessRate: evidenceCompletenessMetric(reference, actual),
    unsupportedConclusionRateMax: unsupportedConclusionMetric(actual)
  }
  result.formalEvidence = {
    required: evidenceValues(reference, true) || [],
    provided: evidenceValues(actual, false) || [],
    conclusionCount: conclusions(actual).length,
    unsupportedConclusionCount: conclusions(actual).filter((item) => {
      const refs = item && typeof item === 'object' ? item.evidenceRefs ?? item.evidence ?? item.sourceRefs : null
      return !Array.isArray(refs) || refs.length === 0
    }).length
  }
  return result
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function aggregateStatistic(metric, values) {
  return MAX_METRICS.has(metric) ? Math.max(...values) : mean(values)
}

function thresholdFailure(metric, value, threshold) {
  const relation = LOWER_IS_BETTER_METRICS.has(metric) ? '<=' : '>='
  if (!Number.isFinite(value) || !Number.isFinite(Number(threshold)) || (relation === '<=' ? value > Number(threshold) : value < Number(threshold))) {
    return { code: 'SPECIAL_GAS_VALIDATION_THRESHOLD_FAILED', metric, value, threshold: Number(threshold), relation }
  }
  return null
}

export function aggregateSpecialGasValidation(caseMetrics, { thresholds, seed = 20260714, iterations = 1000 } = {}) {
  if (!Array.isArray(caseMetrics) || caseMetrics.length === 0) throw new Error('特气验证必须包含至少一个案例指标')
  if (!thresholds || typeof thresholds !== 'object') throw new Error('特气验证门槛必须来自冻结 manifest')
  const metrics = {}
  const bootstrapIntervals = {}
  const failures = []
  for (const metric of SPECIAL_GAS_METRIC_KEYS) {
    const values = caseMetrics.map((item) => finiteNumber(item?.[metric]))
    const evaluable = values.filter((value) => value !== null)
    if (evaluable.length !== values.length || evaluable.length === 0) {
      metrics[metric] = null
      bootstrapIntervals[metric] = { status: 'not-evaluable', pointEstimate: null, confidence95: [null, null], iterations, seed, sampleSize: evaluable.length }
      failures.push(thresholdFailure(metric, null, thresholds[metric]))
      continue
    }
    const interval = bootstrapInterval(evaluable, (sample) => aggregateStatistic(metric, sample), { seed, iterations })
    metrics[metric] = interval.estimate
    bootstrapIntervals[metric] = {
      status: interval.status,
      pointEstimate: interval.estimate,
      confidence95: [interval.lower, interval.upper],
      iterations: interval.iterations,
      seed,
      sampleSize: interval.sampleSize
    }
    const failure = thresholdFailure(metric, interval.estimate, thresholds[metric])
    if (failure) failures.push({ ...failure, confidence95: [interval.lower, interval.upper] })
  }
  const resultHash = createHash('sha256').update(JSON.stringify({ caseMetrics, metrics, bootstrapIntervals, failures, thresholds, seed, iterations })).digest('hex')
  return { metrics, bootstrapIntervals, failures, resultHash, caseCount: caseMetrics.length, seed, iterations }
}
