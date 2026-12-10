import {
  TELEMETRY_QUALITY,
  TELEMETRY_SOURCE_TYPE,
  validateTelemetrySnapshot
} from './contract.js'
import { createSeededRandom, hashSeed } from './seededRandom.js'
import { SIMULATION_THRESHOLD_SOURCE, TELEMETRY_SCENARIOS } from './scenarioCatalog.js'

const DEFAULT_BASE_TIME = '2026-07-13T00:00:00.000Z'

function scenarioFactor(scenarioId, tick) {
  if (scenarioId === 'slow-degradation') return 1 + Math.max(0, tick) * 0.04
  if (scenarioId === 'step-change') return tick >= 5 ? 1.38 : 1
  return 1
}

function signalStatus(value, threshold) {
  if (value >= threshold * 1.2) return 'alarm'
  if (value >= threshold) return 'warning'
  return 'normal'
}

export function createSimulationProvider(options = {}) {
  const seed = Number.isFinite(Number(options.seed)) ? Number(options.seed) : 20260713
  const providerId = options.providerId || 'simulation-provider-v1'
  const baseTime = Date.parse(options.baseTime || DEFAULT_BASE_TIME)
  const catalog = options.scenarioCatalog || TELEMETRY_SCENARIOS

  async function readSnapshot(context = {}) {
    const scenarioId = String(context.scenarioId || 'normal')
    const scenario = catalog[scenarioId]
    if (!scenario) {
      const error = new Error(`未知仿真场景：${scenarioId}`)
      error.code = 'TELEMETRY_SCENARIO_NOT_FOUND'
      throw error
    }
    const tick = Math.max(0, Number(context.tick) || 0)
    const timestamp = new Date(baseTime + tick * 1000).toISOString()

    if (scenarioId === 'data-interruption' && tick >= 5) {
      return validateTelemetrySnapshot({
        providerId,
        sourceType: TELEMETRY_SOURCE_TYPE.SIMULATION,
        timestamp,
        quality: TELEMETRY_QUALITY.STALE,
        scenarioId,
        seed,
        generatedAt: timestamp,
        signals: []
      })
    }

    const random = createSeededRandom(hashSeed(`${seed}:${scenarioId}:${tick}`))
    const factor = scenarioFactor(scenarioId, tick)
    const fault = scenarioId === 'sensor-fault' && tick >= 3
    const signals = scenario.signals.map((definition, index) => {
      const jitter = (random() - 0.5) * 0.04
      const rawValue = definition.baseline * factor * (1 + jitter)
      const value = Number(rawValue.toFixed(definition.unit === 'MPa' ? 3 : 1))
      return {
        id: definition.id,
        name: definition.name,
        value,
        unit: definition.unit,
        threshold: definition.threshold,
        thresholdSource: SIMULATION_THRESHOLD_SOURCE,
        status: fault && index === 0 ? 'unknown' : signalStatus(value, definition.threshold),
        quality: fault && index === 0 ? 'invalid' : 'good',
        candidateNodes: definition.candidateNodes || []
      }
    })

    return validateTelemetrySnapshot({
      providerId,
      sourceType: TELEMETRY_SOURCE_TYPE.SIMULATION,
      timestamp,
      quality: fault ? TELEMETRY_QUALITY.DEGRADED : TELEMETRY_QUALITY.GOOD,
      scenarioId,
      seed,
      generatedAt: timestamp,
      signals
    })
  }

  return Object.freeze({
    async getCapabilities() {
      return {
        providerId,
        available: true,
        sourceType: TELEMETRY_SOURCE_TYPE.SIMULATION,
        scenarios: Object.keys(catalog),
        scenarioCatalog: Object.values(catalog).map(({ id, label, description }) => ({ id, label, description })),
        deterministic: true
      }
    },
    readSnapshot,
    async subscribe(context = {}, onSnapshot) {
      let tick = Math.max(0, Number(context.tick) || 0)
      const intervalMs = Math.max(250, Number(context.intervalMs) || 1000)
      const publish = async () => onSnapshot(await readSnapshot({ ...context, tick: tick++ }))
      await publish()
      const timer = setInterval(() => { publish().catch(() => {}) }, intervalMs)
      return () => clearInterval(timer)
    }
  })
}
