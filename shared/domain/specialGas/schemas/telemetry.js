const TELEMETRY_SOURCE_TYPES = Object.freeze(['simulation', 'file-replay', 'external-json'])

function invalid(message) {
  const error = new Error(message)
  error.code = 'INVALID_TELEMETRY_REPLAY'
  return error
}

export function validateTelemetryReplay(samples, options = {}) {
  const envelope = Array.isArray(samples) ? { samples, sourceType: options.sourceType } : (samples || {})
  const rows = envelope.samples
  if (!Array.isArray(rows) || rows.length > 10000) throw invalid('遥测回放必须是最多10000条样本的数组')
  const sourceType = String(envelope.sourceType || options.sourceType || 'file-replay')
  if (!TELEMETRY_SOURCE_TYPES.includes(sourceType)) throw invalid('遥测来源类型无效')
  const normalized = rows.map((sample, index) => {
    const recordedAt = sample?.recordedAt
    if (!recordedAt || Number.isNaN(Date.parse(recordedAt))) throw invalid(`第 ${index + 1} 条样本时间戳无效`)
    const signals = sample?.signals
    if (!signals || typeof signals !== 'object' || Array.isArray(signals)) throw invalid(`第 ${index + 1} 条样本信号无效`)
    for (const [name, value] of Object.entries(signals)) {
      if (!Number.isFinite(Number(value))) throw invalid(`第 ${index + 1} 条样本信号 ${name} 不是数值`)
    }
    return { ...structuredClone(sample), recordedAt, signals: Object.fromEntries(Object.entries(signals).map(([name, value]) => [name, Number(value)])) }
  })
  return {
    schemaVersion: 'telemetry.v2',
    sourceType,
    provenanceStatus: sourceType === 'simulation' ? 'synthetic' : 'unverified',
    samples: normalized
  }
}

export { TELEMETRY_SOURCE_TYPES }
