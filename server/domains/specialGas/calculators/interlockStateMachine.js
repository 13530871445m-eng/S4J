function parsePositiveThreshold(value) {
  if (value === undefined || value === null || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? num : null
}

const VOTING_NEEDED = Object.freeze({ '1oo1': 1, '1oo2': 1, '2oo2': 2, '2oo3': 2 })

function detectorHits(sample, threshold, detectorCount, delaySeconds) {
  let hits = 0
  for (let index = 0; index < detectorCount; index += 1) {
    const stagger = Math.max(0, Number(delaySeconds || 0)) * index
    if (Number(sample.timeSeconds) + 1e-12 >= stagger && Number(sample.cabinetPpm) >= threshold) hits += 1
  }
  return hits
}

export function evaluateInterlock({ series = [], detector = {}, shutdown = {}, ventilation = {}, voting = '1oo1', detectorCount } = {}) {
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

  const policy = VOTING_NEEDED[voting] ? voting : '1oo1'
  const votesNeeded = VOTING_NEEDED[policy]
  const count = Number.isInteger(Number(detectorCount)) && Number(detectorCount) > 0
    ? Number(detectorCount)
    : (policy === '1oo1' ? 1 : policy === '2oo3' ? 3 : 2)
  const trigger = series.find((sample) => detectorHits(sample, threshold, count, detector.responseDelaySeconds) >= votesNeeded)
  if (!trigger) {
    return {
      status: 'complete',
      triggered: false,
      thresholdPpm: threshold,
      responseDelaySeconds: Math.max(0, Number(detector.responseDelaySeconds || 0)),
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
    responseDelaySeconds: Math.max(0, Number(detector.responseDelaySeconds || 0)),
    voting: policy,
    detectorCount: count,
    events,
    ventilationAvailable: ventilation.available !== false,
    tailGasRemovalEfficiency: ventilation.tailGasRemovalEfficiency ?? null,
    limitations: ['事件时间来自输入序列与配置延迟']
  }
}
