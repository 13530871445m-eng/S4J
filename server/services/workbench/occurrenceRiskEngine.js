const REQUIREMENTS = Object.freeze([
  ['normal-operation-samples', (input) => Array.isArray(input.normalOperationSamples) && input.normalOperationSamples.length > 0],
  ['exposure-duration', (input) => Number(input.exposureDuration) > 0],
  ['timestamped-conditions', (input) => Array.isArray(input.timestampedConditions) && input.timestampedConditions.length > 0],
  ['alarm-history', (input) => Array.isArray(input.alarmHistory)],
  ['maintenance-history', (input) => Array.isArray(input.maintenanceHistory)],
  ['near-miss-events', (input) => Array.isArray(input.nearMissEvents)],
  ['prediction-window', (input) => parseDurationHours(input.predictionWindow, input.timeUnit) > 0]
])

const UNIT_HOURS = Object.freeze({
  hour: 1,
  hours: 1,
  h: 1,
  day: 24,
  days: 24,
  d: 24,
  week: 24 * 7,
  weeks: 24 * 7,
  w: 24 * 7,
  year: 24 * 365,
  years: 24 * 365,
  y: 24 * 365
})

function round(value, digits = 6) {
  if (!Number.isFinite(value)) return null
  return Number(value.toFixed(digits))
}

function parseDurationHours(value, defaultUnit = 'hour') {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value * (UNIT_HOURS[String(defaultUnit || 'hour').toLowerCase()] || 1)
  }
  const text = String(value ?? '').trim().toLowerCase()
  if (!text) return 0
  const match = text.match(/^(\d+(?:\.\d+)?)\s*([a-z]+)?$/)
  if (!match) return 0
  const amount = Number(match[1])
  if (!(amount > 0)) return 0
  const unit = match[2] || String(defaultUnit || 'hour').toLowerCase()
  const factor = UNIT_HOURS[unit]
  return factor ? amount * factor : 0
}

function inverseNorm(p) {
  const a1 = -39.6968302866538
  const a2 = 220.946098424521
  const a3 = -275.928510446969
  const a4 = 138.357751867269
  const a5 = -30.6647980661472
  const a6 = 2.50662827745924
  const b1 = -54.4760987982241
  const b2 = 161.585836858041
  const b3 = -155.698979859887
  const b4 = 66.8013118877197
  const b5 = -13.2806815528857
  const c1 = -0.00778489400243029
  const c2 = -0.322396458041136
  const c3 = -2.40075827716184
  const c4 = -2.54973253934373
  const c5 = 4.37466414146497
  const c6 = 2.93816398269878
  const d1 = 0.00778469570904146
  const d2 = 0.32246712907004
  const d3 = 2.445134137143
  const d4 = 3.75440866190742
  const plow = 0.02425
  const phigh = 1 - plow
  let q
  let r
  if (p < plow) {
    q = Math.sqrt(-2 * Math.log(p))
    return (((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6)
      / ((((d1 * q + d2) * q + d3) * q + d4) * q + 1)
  }
  if (p > phigh) {
    q = Math.sqrt(-2 * Math.log(1 - p))
    return -(((((c1 * q + c2) * q + c3) * q + c4) * q + c5) * q + c6)
      / ((((d1 * q + d2) * q + d3) * q + d4) * q + 1)
  }
  q = p - 0.5
  r = q * q
  return (((((a1 * r + a2) * r + a3) * r + a4) * r + a5) * r + a6) * q
    / (((((b1 * r + b2) * r + b3) * r + b4) * r + b5) * r + 1)
}

function chiSquareQuantile(p, degrees) {
  if (degrees <= 0) return 0
  const z = inverseNorm(p)
  const term = 1 - 2 / (9 * degrees) + z * Math.sqrt(2 / (9 * degrees))
  return Math.max(0, degrees * term * term * term)
}

function poissonCountInterval(count, alpha = 0.05) {
  const k = Math.max(0, Number(count) || 0)
  const lower = k === 0 ? 0 : 0.5 * chiSquareQuantile(alpha / 2, 2 * k)
  const upper = 0.5 * chiSquareQuantile(1 - alpha / 2, 2 * (k + 1))
  return { lower, upper }
}

function eventCount(events) {
  return Array.isArray(events) ? events.length : 0
}

function disabledResult(missing) {
  return {
    status: 'disabled',
    modelId: 'occurrence-risk',
    modelVersion: '0.2.0',
    method: 'poisson-exposure-rate',
    missing,
    requirements: REQUIREMENTS.map(([key]) => key),
    probability: null,
    limitations: [
      '缺少正常运行、暴露时长或明确时间窗等必要数据，设备事故发生概率功能未启用。',
      '历史事故案例不能替代正常运行样本或设备暴露数据。'
    ]
  }
}

export function evaluateOccurrenceRisk(input = {}) {
  const missing = REQUIREMENTS
    .filter(([, predicate]) => !predicate(input))
    .map(([key]) => key)

  if (missing.length > 0) return disabledResult(missing)

  const timeUnit = String(input.timeUnit || 'hour')
  const exposureHours = parseDurationHours(input.exposureDuration, timeUnit)
  const windowHours = parseDurationHours(input.predictionWindow, timeUnit)
  if (!(exposureHours > 0) || !(windowHours > 0)) {
    return {
      status: 'data-insufficient',
      modelId: 'occurrence-risk',
      modelVersion: '0.2.0',
      method: 'poisson-exposure-rate',
      missing: [
        !(exposureHours > 0) ? 'exposure-duration' : null,
        !(windowHours > 0) ? 'prediction-window' : null
      ].filter(Boolean),
      requirements: REQUIREMENTS.map(([key]) => key),
      probability: null,
      limitations: ['暴露时长或预测时间窗无法换算成有效小时数，未估计发生概率。']
    }
  }

  const nearMissCount = eventCount(input.nearMissEvents)
  const observedAccidentCount = eventCount(input.observedAccidentEvents)
  const events = nearMissCount + observedAccidentCount
  const ratePerHour = events / exposureHours
  const expected = ratePerHour * windowHours
  const probability = 1 - Math.exp(-expected)
  const countInterval = poissonCountInterval(events)
  const lower = 1 - Math.exp(-(countInterval.lower / exposureHours) * windowHours)
  const upper = 1 - Math.exp(-(countInterval.upper / exposureHours) * windowHours)

  return {
    status: 'research',
    modelId: 'occurrence-risk',
    modelVersion: '0.2.0',
    method: 'poisson-exposure-rate',
    missing: [],
    requirements: REQUIREMENTS.map(([key]) => key),
    probability: round(probability),
    probabilityInterval: {
      lower: round(Math.max(0, lower)),
      upper: round(Math.min(1, upper)),
      method: 'garwood-poisson'
    },
    eventCount: events,
    nearMissCount,
    observedAccidentCount,
    exposureHours: round(exposureHours, 4),
    predictionWindowHours: round(windowHours, 4),
    ratePerHour: round(ratePerHour, 8),
    sampleCount: input.normalOperationSamples.length,
    conditionCount: input.timestampedConditions.length,
    alarmCount: eventCount(input.alarmHistory),
    maintenanceCount: eventCount(input.maintenanceHistory),
    limitations: [
      '该概率是给定暴露时长和事件计数下的泊松过程研究估计，尚未通过时间切分验证和概率校准。',
      '历史事故案例库不进入该估计；只有显式提供的运行、暴露和事件记录才会被使用。',
      events === 0 ? '观察期内事件计数为 0，点估计接近 0，但仍给出泊松上界。' : '事件计数来自未遂事件与显式提供的观察期事故记录。'
    ]
  }
}

export { REQUIREMENTS, parseDurationHours, poissonCountInterval }
