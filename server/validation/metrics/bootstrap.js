import { createHash } from 'node:crypto'

function seededRandom(seed) {
  let state = createHash('sha256').update(String(seed)).digest().readUInt32LE(0) || 0x6d2b79f5
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function quantile(sorted, probability) {
  if (sorted.length === 1) return sorted[0]
  const position = (sorted.length - 1) * probability
  const lower = Math.floor(position)
  const upper = Math.ceil(position)
  if (lower === upper) return sorted[lower]
  const ratio = position - lower
  return sorted[lower] * (1 - ratio) + sorted[upper] * ratio
}

export function bootstrapInterval(values, statistic, options = {}) {
  if (!Array.isArray(values)) throw new TypeError('Bootstrap values must be an array')
  if (typeof statistic !== 'function') throw new TypeError('Bootstrap statistic must be a function')
  const iterations = Number(options.iterations ?? 1000)
  if (!Number.isInteger(iterations) || iterations <= 0) throw new Error('Bootstrap iterations must be a positive integer')
  if (values.some((value) => !Number.isFinite(Number(value)))) throw new Error('Bootstrap values must be finite numbers')
  const numericValues = values.map(Number)
  if (numericValues.length === 0) {
    return {
      status: 'not-evaluable',
      estimate: null,
      lower: null,
      upper: null,
      confidenceLevel: 0.95,
      iterations,
      sampleSize: 0
    }
  }

  const estimate = Number(statistic([...numericValues]))
  if (!Number.isFinite(estimate)) throw new Error('Bootstrap statistic returned a non-finite estimate')
  const random = seededRandom(options.seed ?? 20260713)
  const distribution = []
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const sample = Array.from({ length: numericValues.length }, () => numericValues[Math.floor(random() * numericValues.length)])
    const value = Number(statistic(sample))
    if (!Number.isFinite(value)) throw new Error('Bootstrap statistic returned a non-finite resample value')
    distribution.push(value)
  }
  distribution.sort((left, right) => left - right)
  return {
    status: 'evaluable',
    estimate,
    lower: quantile(distribution, 0.025),
    upper: quantile(distribution, 0.975),
    confidenceLevel: 0.95,
    iterations,
    sampleSize: numericValues.length
  }
}
