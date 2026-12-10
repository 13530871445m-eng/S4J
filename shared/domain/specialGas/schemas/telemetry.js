function invalid(message) {
  const error = new Error(message)
  error.code = 'INVALID_TELEMETRY_REPLAY'
  return error
}

export function validateTelemetryReplay(samples) {
  if (!Array.isArray(samples) || samples.length > 10000) throw invalid('遥测回放必须是最多10000条样本的数组')
  const normalized = samples.map((sample, index) => {
    const recordedAt = sample?.recordedAt
    if (!recordedAt || Number.isNaN(Date.parse(recordedAt))) throw invalid(`第 ${index + 1} 条样本时间戳无效`)
    const signals = sample?.signals
    if (!signals || typeof signals !== 'object' || Array.isArray(signals)) throw invalid(`第 ${index + 1} 条样本信号无效`)
    for (const [name, value] of Object.entries(signals)) {
      if (!Number.isFinite(Number(value))) throw invalid(`第 ${index + 1} 条样本信号 ${name} 不是数值`)
    }
    return { ...structuredClone(sample), recordedAt, signals: Object.fromEntries(Object.entries(signals).map(([name, value]) => [name, Number(value)])) }
  })
  return { sourceType: 'file-replay', provenanceStatus: 'unverified', samples: normalized }
}

