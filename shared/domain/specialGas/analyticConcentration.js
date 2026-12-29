const GAS_CONSTANT = 8.314462618

function positive(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(number, 0) : fallback
}

function ppmFromMass(massKg, volumeM3, { molarMassKgMol, temperatureK, pressurePa }) {
  const density = Number(pressurePa) * Number(molarMassKgMol) / (GAS_CONSTANT * Number(temperatureK))
  return (Math.max(massKg, 0) / volumeM3) / density * 1_000_000
}

function flowAt(payload, timeSeconds) {
  const base = positive(payload.massFlowKgS)
  if (payload.shutdownAvailable === false || payload.shutdownCommandSeconds == null || payload.shutdownCommandSeconds === '') return base
  const start = Number(payload.shutdownCommandSeconds)
  const end = payload.shutdownCompleteSeconds == null || payload.shutdownCompleteSeconds === ''
    ? start
    : Number(payload.shutdownCompleteSeconds)
  if (timeSeconds <= start) return base
  if (end <= start || timeSeconds >= end) return 0
  return base * Math.max(0, (end - timeSeconds) / (end - start))
}

function derivatives(state, payload, timeSeconds) {
  const [cabinet, room] = state
  const flow = flowAt(payload, timeSeconds)
  const cabinetVolume = Number(payload.cabinetVolumeM3)
  const roomVolume = Number(payload.roomVolumeM3)
  const mixing = positive(payload.mixingFlowM3S, 0.1)
  const lev = payload.levFlowM3S == null || payload.levFlowM3S === ''
    ? positive(payload.exhaustFlowM3S)
    : positive(payload.levFlowM3S)
  const roomExhaust = positive(payload.roomExhaustFlowM3S)
  let cabinetIn
  let levRate
  let escape
  if (lev <= 0) {
    cabinetIn = 0
    levRate = 0
    escape = flow + mixing * Math.max(cabinet, 0) / cabinetVolume
  } else {
    cabinetIn = flow
    levRate = lev * Math.max(cabinet, 0) / cabinetVolume
    escape = mixing * Math.max(cabinet, 0) / cabinetVolume
  }
  const roomRate = roomExhaust * Math.max(room, 0) / roomVolume
  return [
    cabinetIn - levRate - escape,
    escape - roomRate,
    flow,
    levRate,
    roomRate
  ]
}

function rk4(state, step, payload, timeSeconds) {
  const k1 = derivatives(state, payload, timeSeconds)
  const k2 = derivatives(state.map((value, index) => value + step * k1[index] / 2), payload, timeSeconds + step / 2)
  const k3 = derivatives(state.map((value, index) => value + step * k2[index] / 2), payload, timeSeconds + step / 2)
  const k4 = derivatives(state.map((value, index) => value + step * k3[index]), payload, timeSeconds + step)
  return state.map((value, index) => Math.max(0, value + step * (k1[index] + 2 * k2[index] + 2 * k3[index] + k4[index]) / 6))
}

function eventMarks(payload) {
  return ['shutdownCommandSeconds', 'shutdownCompleteSeconds', 'detectorTripSeconds']
    .map((key) => payload[key])
    .filter((value) => value != null && value !== '')
    .map(Number)
    .filter(Number.isFinite)
}

export function interpolateCrossingTime(series, field, thresholdPpm) {
  if (!Array.isArray(series) || series.length === 0) return null
  const threshold = Number(thresholdPpm)
  if (!(threshold > 0)) return null
  if (Number(series[0][field]) >= threshold) return Number(series[0].timeSeconds)
  for (let index = 1; index < series.length; index += 1) {
    const previous = Number(series[index - 1][field])
    const current = Number(series[index][field])
    if (previous < threshold && current >= threshold) {
      const span = current - previous
      const weight = span === 0 ? 0 : (threshold - previous) / span
      const t0 = Number(series[index - 1].timeSeconds)
      const t1 = Number(series[index].timeSeconds)
      return t0 + weight * (t1 - t0)
    }
  }
  return null
}

export function simulateIndependentTwoZone(payload = {}) {
  const duration = Number(payload.durationSeconds ?? 60)
  const step = Number(payload.timeStepSeconds ?? 1)
  const cabinetVolume = Number(payload.cabinetVolumeM3)
  const roomVolume = Number(payload.roomVolumeM3)
  if (!(duration >= 0) || !(step > 0) || !(cabinetVolume > 0) || !(roomVolume > 0)) {
    throw new Error('independent two-zone inputs must be positive')
  }
  let state = [0, 0, 0, 0, 0]
  let currentPayload = { ...payload }
  const series = []
  const snapshot = (timeSeconds, current) => {
    series.push({
      timeSeconds,
      cabinetPpm: ppmFromMass(current[0], cabinetVolume, payload),
      roomPpm: ppmFromMass(current[1], roomVolume, payload),
      releasedMassKg: current[2],
      exhaustedMassKg: current[3] + current[4],
      inventoryMassKg: current[0] + current[1],
      massBalanceResidualKg: current[2] - (current[3] + current[4]) - (current[0] + current[1])
    })
  }
  snapshot(0, state)
  let elapsed = 0
  let trippedAt = null
  const detectorAvailable = payload.detectorAvailable !== false
  const shutdownAvailable = payload.shutdownAvailable !== false
  const threshold = Number(payload.detectorThresholdPpm)
  while (elapsed < duration - 1e-12) {
    let currentStep = Math.min(step, duration - elapsed)
    const marks = eventMarks(currentPayload).filter((mark) => elapsed < mark && mark < elapsed + currentStep - 1e-15)
    if (marks.length) currentStep = Math.min(...marks) - elapsed
    state = rk4(state, currentStep, currentPayload, elapsed)
    elapsed += currentStep
    const cabinetPpm = ppmFromMass(state[0], cabinetVolume, payload)
    if (
      trippedAt == null
      && detectorAvailable
      && shutdownAvailable
      && Number.isFinite(threshold)
      && threshold > 0
      && cabinetPpm >= threshold
    ) {
      trippedAt = elapsed
      const commandAt = trippedAt + positive(payload.detectorDelaySeconds) + positive(payload.shutdownDelaySeconds)
      const completeAt = commandAt + positive(payload.shutdownCompletionDelaySeconds)
      currentPayload = {
        ...currentPayload,
        detectorTripSeconds: trippedAt,
        shutdownCommandSeconds: commandAt,
        shutdownCompleteSeconds: completeAt,
        shutdownAvailable: true
      }
    }
    snapshot(elapsed, state)
  }
  return {
    series,
    shutdownTimeSeconds: currentPayload.shutdownCompleteSeconds ?? null,
    detectorTripSeconds: trippedAt
  }
}

export function buildThresholdCrossings(series, thresholdReferences = [], zone = 'room') {
  const field = zone === 'cabinet' ? 'cabinetPpm' : 'roomPpm'
  return (thresholdReferences || [])
    .filter((item) => Number(item?.valuePpm) > 0 && item.sourceRef && item.sourceLocator)
    .map((item) => {
      const timeSeconds = interpolateCrossingTime(series, field, item.valuePpm)
      const peakObservedPpm = Math.max(...series.map((point) => Number(point[field] || 0)), 0)
      return {
        id: item.id,
        threshold: item.id,
        zone,
        valuePpm: Number(item.valuePpm),
        crossed: timeSeconds != null,
        timeSeconds,
        peakObservedPpm,
        sourceRef: item.sourceRef,
        sourceLocator: item.sourceLocator
      }
    })
}
