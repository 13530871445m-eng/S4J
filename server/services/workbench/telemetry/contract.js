export const TELEMETRY_SOURCE_TYPE = Object.freeze({
  SIMULATION: 'simulation',
  REAL: 'real',
  REPLAY: 'replay'
})

export const TELEMETRY_QUALITY = Object.freeze({
  GOOD: 'good',
  DEGRADED: 'degraded',
  STALE: 'stale',
  INVALID: 'invalid'
})

const SIGNAL_STATUS = new Set(['normal', 'warning', 'alarm', 'unknown'])

export function validateTelemetrySnapshot(snapshot = {}) {
  if (!String(snapshot.providerId ?? '').trim()) throw new Error('TelemetrySnapshot.providerId is required')
  if (!Object.values(TELEMETRY_SOURCE_TYPE).includes(snapshot.sourceType)) {
    throw new Error('TelemetrySnapshot.sourceType is invalid')
  }
  if (!Object.values(TELEMETRY_QUALITY).includes(snapshot.quality)) {
    throw new Error('TelemetrySnapshot.quality is invalid')
  }
  if (!String(snapshot.timestamp ?? '').trim() || Number.isNaN(Date.parse(snapshot.timestamp))) {
    throw new Error('TelemetrySnapshot.timestamp is invalid')
  }
  if (!Array.isArray(snapshot.signals)) throw new Error('TelemetrySnapshot.signals must be an array')

  for (const signal of snapshot.signals) {
    if (!String(signal.id ?? '').trim()) throw new Error('TelemetrySignal.id is required')
    if (!String(signal.name ?? '').trim()) throw new Error('TelemetrySignal.name is required')
    if (!Number.isFinite(Number(signal.value))) throw new Error(`TelemetrySignal.value is invalid: ${signal.id}`)
    if (!String(signal.unit ?? '').trim()) throw new Error(`TelemetrySignal.unit is required: ${signal.id}`)
    if (!SIGNAL_STATUS.has(signal.status)) throw new Error(`TelemetrySignal.status is invalid: ${signal.id}`)
  }

  return snapshot
}

export function telemetryUnavailableError(message = '真实遥测适配器不可用。') {
  const error = new Error(message)
  error.code = 'TELEMETRY_ADAPTER_UNAVAILABLE'
  return error
}
