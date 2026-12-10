export function evaluateInterlock({ series = [], detector = {}, shutdown = {}, ventilation = {} } = {}) {
  const threshold = Number(detector.thresholdPpm)
  const trigger = series.find((sample) => Number(sample.cabinetPpm) >= threshold)
  if (!trigger || !Number.isFinite(threshold)) return { status: 'data-insufficient', events: [], limitations: ['缺少探测阈值或未观察到越阈'] }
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
  return { status: shutdown.available === false ? 'partial' : 'complete', events, ventilationAvailable: ventilation.available !== false, limitations: ['事件时间来自输入序列与配置延迟'] }
}

