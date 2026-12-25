function parsePositiveThreshold(value) {
  if (value === undefined || value === null || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? num : null
}

export function evaluateInterlock({ series = [], detector = {}, shutdown = {}, ventilation = {} } = {}) {
  const threshold = parsePositiveThreshold(detector.thresholdPpm)
  if (threshold === null || !Array.isArray(series) || series.length === 0) {
    return {
      status: 'data-insufficient',
      triggered: false,
      thresholdPpm: threshold,
      events: [],
      ventilationAvailable: ventilation.available !== false,
      limitations: ['缺少有效探测阈值或浓度时间序列']
    }
  }

  if (detector.available === false) {
    return {
      status: 'partial',
      triggered: false,
      thresholdPpm: threshold,
      events: [],
      ventilationAvailable: ventilation.available !== false,
      tailGasRemovalEfficiency: ventilation.tailGasRemovalEfficiency ?? null,
      limitations: ['气体探测器不可用，无法自动触发联锁']
    }
  }

  const trigger = series.find((sample) => Number(sample.cabinetPpm) >= threshold)
  if (!trigger) {
    return {
      status: 'complete',
      triggered: false,
      thresholdPpm: threshold,
      events: [],
      ventilationAvailable: ventilation.available !== false,
      tailGasRemovalEfficiency: ventilation.tailGasRemovalEfficiency ?? null,
      limitations: ['模拟时间窗内气柜浓度未达到探测阈值，未触发联锁']
    }
  }

  const detectedAt = Number(trigger.timeSeconds)
  const alarmAt = detectedAt + Math.max(0, Number(detector.responseDelaySeconds || 0))
  const commandAt = alarmAt + Math.max(0, Number(shutdown.delaySeconds || 0))
  const completeAt = commandAt + Math.max(0, Number(shutdown.completionDelaySeconds || 0))
  const events = [
    { kind: 'leak-detected', timeSeconds: detectedAt, source: 'detector' },
    { kind: 'alarm', timeSeconds: alarmAt, source: 'detector' },
    { kind: 'shutdown-command', timeSeconds: commandAt, source: shutdown.available === false ? 'unavailable' : 'shutdown' },
    { kind: 'shutdown-complete', timeSeconds: completeAt, source: shutdown.available === false ? 'not-complete' : 'shutdown' }
  ]
  return {
    status: shutdown.available === false ? 'partial' : 'complete',
    triggered: true,
    thresholdPpm: threshold,
    events,
    ventilationAvailable: ventilation.available !== false,
    tailGasRemovalEfficiency: ventilation.tailGasRemovalEfficiency ?? null,
    limitations: ['事件时间来自输入序列与配置延迟']
  }
}
