function parsePositiveThreshold(value) {
  if (value === undefined || value === null || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? num : null
}

const VOTING_NEEDED = Object.freeze({ '1oo1': 1, '1oo2': 1, '2oo2': 2, '2oo3': 2 })

function firstCrossingTime(series, threshold) {
  const points = series
    .map((sample) => ({ time: Number(sample?.timeSeconds), ppm: Number(sample?.cabinetPpm) }))
    .filter((point) => Number.isFinite(point.time) && Number.isFinite(point.ppm))
    .sort((left, right) => left.time - right.time)
  if (points.length === 0) return null
  if (points[0].ppm >= threshold) return points[0].time
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]
    const current = points[index]
    if (previous.ppm < threshold && current.ppm >= threshold) {
      const span = current.time - previous.time
      if (span <= 0 || current.ppm === previous.ppm) return current.time
      return previous.time + ((threshold - previous.ppm) / (current.ppm - previous.ppm)) * span
    }
  }
  return null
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
  const responseDelay = Math.max(0, Number(detector.responseDelaySeconds || 0))
  const crossingTime = firstCrossingTime(series, threshold)
  if (crossingTime === null || count < votesNeeded) {
    return {
      status: 'complete',
      triggered: false,
      thresholdPpm: threshold,
      responseDelaySeconds: responseDelay,
      voting: policy,
      detectorCount: count,
      votesRequired: votesNeeded,
      events: [],
      ventilationAvailable: ventilation.available !== false,
      tailGasRemovalEfficiency: ventilation.tailGasRemovalEfficiency ?? null,
      limitations: [
        count < votesNeeded
          ? `表决 ${policy} 需要至少 ${votesNeeded} 个探测器，当前配置 ${count} 个，无法触发联锁`
          : '模拟时间窗内气柜浓度未达到探测阈值，未触发联锁'
      ]
    }
  }

  // Voting confirmation is relative to the threshold crossing: adjacent voters stagger by one
  // detector response delay, so reaching V votes lands (V - 1) delays after the crossing.
  const detectedAt = crossingTime + (votesNeeded - 1) * responseDelay
  const alarmAt = detectedAt + responseDelay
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
    responseDelaySeconds: responseDelay,
    voting: policy,
    detectorCount: count,
    votesRequired: votesNeeded,
    crossingTimeSeconds: crossingTime,
    events,
    ventilationAvailable: ventilation.available !== false,
    tailGasRemovalEfficiency: ventilation.tailGasRemovalEfficiency ?? null,
    limitations: ['事件时间来自输入序列与配置延迟；多探头表决按越阈后 (votes-1)×响应延迟确认建模']
  }
}
