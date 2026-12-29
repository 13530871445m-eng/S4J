import { quantityToSi } from '../units.js'

function invalid(message) {
  const error = new Error(message)
  error.code = 'INVALID_SCENARIO_INPUT'
  return error
}

function finitePositive(value, label) {
  if (!Number.isFinite(value) || value <= 0) throw invalid(`${label} 必须为正数`)
  return value
}

function nonNegative(value, label) {
  if (!Number.isFinite(value) || value < 0) throw invalid(`${label} 必须为非负数`)
  return value
}

export function normalizeScenarioInput(input = {}) {
  try {
    const leak = input.leak || {}
    const environment = input.environment || {}
    const barriers = input.barriers || {}
    const leakDiameterM = finitePositive(quantityToSi(leak.diameter, 'm'), '泄漏孔径')
    const upstreamPressurePa = finitePositive(quantityToSi(leak.upstreamPressure, 'Pa'), '上游压力')
    const downstreamPressurePa = finitePositive(quantityToSi(leak.downstreamPressure, 'Pa'), '下游压力')
    const temperatureK = finitePositive(quantityToSi(leak.temperature, 'K'), '温度')
    const dischargeCoefficient = Number(leak.dischargeCoefficient)
    if (!Number.isFinite(dischargeCoefficient) || dischargeCoefficient <= 0 || dischargeCoefficient > 1) throw invalid('流量系数必须位于 (0, 1]')
    const cabinetVolumeM3 = finitePositive(quantityToSi(environment.cabinetVolume, 'm3'), '气柜体积')
    const roomVolumeM3 = finitePositive(quantityToSi(environment.roomVolume, 'm3'), '房间体积')
    const exhaustFlowM3S = nonNegative(quantityToSi(environment.exhaustFlow, 'm3/s'), '排风量')
    const detectorDelaySeconds = nonNegative(Number(barriers.detectorDelaySeconds ?? 0), '探测延迟')
    const shutdownDelaySeconds = nonNegative(Number(barriers.shutdownDelaySeconds ?? 0), '切断延迟')
    const tailGasRemovalEfficiency = Number(barriers.tailGasRemovalEfficiency ?? barriers.removalEfficiency ?? 0)
    if (!Number.isFinite(tailGasRemovalEfficiency) || tailGasRemovalEfficiency < 0 || tailGasRemovalEfficiency > 1) throw invalid('尾气去除效率必须位于 [0, 1]')
    if (!String(input.materialId || '').trim() || !String(input.equipmentTemplateId || '').trim()) throw invalid('必须指定物质和设备模板')
    return {
      schemaVersion: 'special-gas-scenario-v1',
      materialId: String(input.materialId),
      equipmentTemplateId: String(input.equipmentTemplateId),
      original: structuredClone(input),
      si: {
        leakDiameterM,
        upstreamPressurePa,
        downstreamPressurePa,
        temperatureK,
        dischargeCoefficient,
        cabinetVolumeM3,
        roomVolumeM3,
        exhaustFlowM3S,
        barriers: { detectorDelaySeconds, shutdownDelaySeconds, tailGasRemovalEfficiency }
      },
      telemetry: structuredClone(input.telemetry || {}),
      ...(input.facilityControls === undefined ? {} : { facilityControls: structuredClone(input.facilityControls) }),
      ...(input.interlockPolicy === undefined ? {} : { interlockPolicy: structuredClone(input.interlockPolicy) })
    }
  } catch (cause) {
    if (cause?.code === 'INVALID_SCENARIO_INPUT') throw cause
    const error = invalid(cause?.message || '场景输入无效')
    error.cause = cause
    throw error
  }
}

