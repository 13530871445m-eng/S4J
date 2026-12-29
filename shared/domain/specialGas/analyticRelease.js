const GAS_CONSTANT = 8.314462618

export function criticalPressureRatio(gamma) {
  const value = Number(gamma)
  if (!Number.isFinite(value) || value <= 1) throw new Error('gamma must be greater than 1')
  return (2 / (value + 1)) ** (value / (value - 1))
}

export function analyticOrificeMassFlowKgS({
  upstreamPressurePa,
  downstreamPressurePa,
  temperatureK,
  diameterM,
  dischargeCoefficient = 0.72,
  gamma,
  molarMassKgMol,
  rfoDiameterM = null
} = {}) {
  const diameter = rfoDiameterM == null ? Number(diameterM) : Math.min(Number(diameterM), Number(rfoDiameterM))
  const area = Math.PI * diameter * diameter / 4
  const specificGasConstant = GAS_CONSTANT / Number(molarMassKgMol)
  const pressureRatio = Number(downstreamPressurePa) / Number(upstreamPressurePa)
  const critical = criticalPressureRatio(gamma)
  if (pressureRatio <= critical) {
    return Number(dischargeCoefficient) * area * Number(upstreamPressurePa) * Math.sqrt(
      Number(gamma) / (specificGasConstant * Number(temperatureK))
      * (2 / (Number(gamma) + 1)) ** ((Number(gamma) + 1) / (Number(gamma) - 1))
    )
  }
  const term = (2 * Number(gamma) / (Number(gamma) - 1) / (specificGasConstant * Number(temperatureK))) * (
    pressureRatio ** (2 / Number(gamma)) - pressureRatio ** ((Number(gamma) + 1) / Number(gamma))
  )
  return Number(dischargeCoefficient) * area * Number(upstreamPressurePa) * Math.sqrt(Math.max(term, 0))
}
