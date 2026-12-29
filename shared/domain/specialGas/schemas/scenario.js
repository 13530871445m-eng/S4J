import { quantityToSi } from '../units.js'

const VOTING_ENUMS = new Set(['1oo1', '1oo2', '2oo2', '2oo3'])
const STORAGE_PHASES = new Set(['gas', 'liquefied', 'two-phase'])
const DETECTOR_LOCATIONS = new Set(['cabinet-exhaust', 'cabinet-interior', 'room', 'vmb', 'scrubber-inlet'])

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

function wantsScenarioV2(input = {}) {
  return input.schemaVersion === 'special-gas-scenario-v2'
    || input.storage !== undefined
    || input.detectorLocations !== undefined
    || input.releaseMode === 'two-phase'
}

function normalizeFacilityControls(value) {
  if (value === undefined) return { exhaustAvailable: true, scrubberAvailable: true, vmbIsolated: false }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid('facilityControls 必须是对象')
  return {
    exhaustAvailable: value.exhaustAvailable !== false,
    scrubberAvailable: value.scrubberAvailable !== false,
    vmbIsolated: value.vmbIsolated === true,
    ...structuredClone(value)
  }
}

function normalizeInterlockPolicy(value) {
  if (value === undefined) return { voting: '1oo1', detectorCount: 1 }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid('interlockPolicy 必须是对象')
  const voting = String(value.voting || '1oo1')
  if (!VOTING_ENUMS.has(voting)) throw invalid('联锁表决必须是 1oo1、1oo2、2oo2 或 2oo3')
  const detectorCount = Number(value.detectorCount ?? (voting === '1oo1' ? 1 : voting === '2oo3' ? 3 : 2))
  if (!Number.isInteger(detectorCount) || detectorCount < 1 || detectorCount > 8) throw invalid('探测器数量必须是 1 到 8 的整数')
  return { ...structuredClone(value), voting, detectorCount }
}

function normalizeStorage(value, materialId) {
  const liquefiedDefault = /^(phosphine|arsine|ammonia)-v1$/.test(String(materialId || ''))
  if (value === undefined) {
    return liquefiedDefault
      ? { phase: 'liquefied', fillFraction: 0.8 }
      : { phase: 'gas', fillFraction: null }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid('storage 必须是对象')
  const phase = String(value.phase || (liquefiedDefault ? 'liquefied' : 'gas'))
  if (!STORAGE_PHASES.has(phase)) throw invalid('储存相态必须是 gas、liquefied 或 two-phase')
  const fillFraction = value.fillFraction == null ? (phase === 'gas' ? null : 0.8) : Number(value.fillFraction)
  if (fillFraction != null && (!Number.isFinite(fillFraction) || fillFraction <= 0 || fillFraction > 1)) {
    throw invalid('充装系数必须位于 (0, 1]')
  }
  return { ...structuredClone(value), phase, fillFraction }
}

function normalizeDetectorLocations(value) {
  if (value === undefined) return ['cabinet-exhaust']
  if (!Array.isArray(value) || value.length === 0) throw invalid('detectorLocations 必须是非空数组')
  return value.map((item) => {
    const location = String(item || '')
    if (!DETECTOR_LOCATIONS.has(location)) throw invalid(`不支持的探头位置: ${location}`)
    return location
  })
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

    const v2 = wantsScenarioV2(input)
    const facilityControls = input.facilityControls === undefined
      ? (v2 ? normalizeFacilityControls(undefined) : undefined)
      : (v2 ? normalizeFacilityControls(input.facilityControls) : structuredClone(input.facilityControls))
    const interlockPolicy = input.interlockPolicy === undefined
      ? (v2 ? normalizeInterlockPolicy(undefined) : undefined)
      : (v2 ? normalizeInterlockPolicy(input.interlockPolicy) : structuredClone(input.interlockPolicy))

    return {
      schemaVersion: v2 ? 'special-gas-scenario-v2' : 'special-gas-scenario-v1',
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
      ...(facilityControls === undefined ? {} : { facilityControls }),
      ...(interlockPolicy === undefined ? {} : { interlockPolicy }),
      ...(v2 ? {
        storage: normalizeStorage(input.storage, input.materialId),
        detectorLocations: normalizeDetectorLocations(input.detectorLocations)
      } : {})
    }
  } catch (cause) {
    if (cause?.code === 'INVALID_SCENARIO_INPUT') throw cause
    const error = invalid(cause?.message || '场景输入无效')
    error.cause = cause
    throw error
  }
}
