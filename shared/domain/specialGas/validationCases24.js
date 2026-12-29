import { SPECIAL_GAS_EQUIPMENT } from './equipmentCatalog.js'
import { SPECIAL_GAS_MATERIALS } from './materialCatalog.js'
import { analyticOrificeMassFlowKgS } from './analyticRelease.js'
import { buildThresholdCrossings, simulateIndependentTwoZone } from './analyticConcentration.js'

const EQUIPMENT = SPECIAL_GAS_EQUIPMENT[0]
const FMEA_LABELS = EQUIPMENT.components.map((item) => item.failureMode)
const HAZOP_LABELS = EQUIPMENT.hazopRules.flatMap((rule) => rule.guidewords.map((guideword) => `${guideword} ${rule.parameter}`))

const MATERIAL_BY_PREFIX = Object.freeze({
  silane: 'silane-v1',
  hydrogen: 'hydrogen-v1',
  chlorine: 'chlorine-v1'
})

const SCENARIO_TYPES = Object.freeze([
  'normal',
  'micro-leak',
  'critical-flow',
  'unchoked-flow',
  'exhaust-failure',
  'detector-failure',
  'shutdown-failure',
  'common-cause-failure'
])

function materialOf(materialId) {
  return SPECIAL_GAS_MATERIALS.find((item) => item.id === materialId)
}

function leakDiameterMm(scenarioType) {
  if (scenarioType === 'micro-leak') return 0.3
  if (scenarioType === 'critical-flow') return 2
  if (scenarioType === 'unchoked-flow') return 1.2
  return 0.8
}

function upstreamMPa(materialId, scenarioType) {
  if (scenarioType === 'unchoked-flow') return materialId === 'hydrogen-v1' ? 0.18 : 0.16
  if (materialId === 'hydrogen-v1') return 0.8
  if (materialId === 'chlorine-v1') return 0.6
  return 0.7
}

function exhaustM3h(scenarioType) {
  return scenarioType === 'exhaust-failure' ? 0 : 720
}

function lopaFor(scenarioType) {
  if (scenarioType === 'common-cause-failure') {
    return {
      initiatingFrequencyPerYear: 0.1,
      modifiers: [1],
      ipls: [
        { id: 'detector-v1', pfd: 0.1, independentGroup: 'shared-power' },
        { id: 'shutdown-v1', pfd: 0.1, independentGroup: 'shared-power' }
      ]
    }
  }
  return {
    initiatingFrequencyPerYear: 0.1,
    modifiers: [1],
    ipls: [
      { id: 'detector-v1', pfd: 0.1, independentGroup: 'gds' },
      { id: 'shutdown-v1', pfd: 0.1, independentGroup: 'esd' },
      { id: 'exhaust-v1', pfd: 0.1, independentGroup: 'lev' }
    ]
  }
}

function interlockFor(scenarioType) {
  return {
    detector: { available: scenarioType !== 'detector-failure' && scenarioType !== 'common-cause-failure' },
    shutdown: { available: scenarioType !== 'shutdown-failure' && scenarioType !== 'common-cause-failure', delaySeconds: scenarioType === 'shutdown-failure' ? 8 : 3 }
  }
}

export function buildValidationScenario(materialId, scenarioType) {
  return {
    scenarioType,
    materialId,
    equipmentTemplateId: 'gas-cabinet-v1',
    leak: {
      diameter: { value: leakDiameterMm(scenarioType), unit: 'mm' },
      upstreamPressure: { value: upstreamMPa(materialId, scenarioType), unit: 'MPa' },
      downstreamPressure: { value: 101325, unit: 'Pa' },
      temperature: { value: 25, unit: 'C' },
      dischargeCoefficient: 0.72,
      rfoDiameterM: 0.0003
    },
    environment: {
      cabinetVolume: { value: 1.2, unit: 'm3' },
      roomVolume: { value: 80, unit: 'm3' },
      exhaustFlow: { value: exhaustM3h(scenarioType), unit: 'm3/h' }
    },
    barriers: {
      detectorDelaySeconds: scenarioType === 'detector-failure' ? 30 : 2,
      shutdownDelaySeconds: scenarioType === 'shutdown-failure' ? 8 : 3,
      tailGasRemovalEfficiency: 0.8
    },
    interlock: interlockFor(scenarioType),
    lopa: lopaFor(scenarioType),
    durationSeconds: 60,
    timeStepSeconds: 1
  }
}

export function buildIndependentReference(materialId, scenario) {
  const material = materialOf(materialId)
  const diameterM = Number(scenario.leak.diameter.value) / 1000
  const massFlowKgS = analyticOrificeMassFlowKgS({
    upstreamPressurePa: Number(scenario.leak.upstreamPressure.value) * 1e6,
    downstreamPressurePa: Number(scenario.leak.downstreamPressure.value),
    temperatureK: Number(scenario.leak.temperature.value) + 273.15,
    diameterM,
    dischargeCoefficient: scenario.leak.dischargeCoefficient,
    gamma: material.properties.gamma,
    molarMassKgMol: material.properties.molarMassKgMol,
    rfoDiameterM: scenario.leak.rfoDiameterM
  })
  const detectorAvailable = scenario.interlock?.detector?.available !== false
  const shutdownAvailable = scenario.interlock?.shutdown?.available !== false
  const detectorDelay = Number(scenario.barriers.detectorDelaySeconds || 0)
  const shutdownDelay = Number(scenario.barriers.shutdownDelaySeconds || 0)
  const positiveThresholds = (material.properties.thresholdReferences || [])
    .map((item) => Number(item?.valuePpm))
    .filter((value) => Number.isFinite(value) && value > 0)
  const detectorThresholdPpm = positiveThresholds.length ? Math.min(...positiveThresholds) : null
  const independent = simulateIndependentTwoZone({
    massFlowKgS,
    cabinetVolumeM3: Number(scenario.environment.cabinetVolume.value),
    roomVolumeM3: Number(scenario.environment.roomVolume.value),
    exhaustFlowM3S: Number(scenario.environment.exhaustFlow.value) / 3600,
    levFlowM3S: Number(scenario.environment.exhaustFlow.value) / 3600,
    mixingFlowM3S: 0.1,
    durationSeconds: Number(scenario.durationSeconds || 60),
    timeStepSeconds: Number(scenario.timeStepSeconds || 1),
    molarMassKgMol: material.properties.molarMassKgMol,
    temperatureK: Number(scenario.leak.temperature.value) + 273.15,
    pressurePa: Number(scenario.leak.downstreamPressure.value),
    detectorDelaySeconds: detectorDelay,
    shutdownDelaySeconds: shutdownDelay,
    shutdownCompletionDelaySeconds: Number(scenario.interlock?.shutdown?.completionDelaySeconds || 0),
    detectorThresholdPpm,
    detectorAvailable,
    shutdownAvailable,
    tailGasRemovalEfficiency: Number(scenario.barriers.tailGasRemovalEfficiency || 0)
  })
  const tripAt = independent.detectorTripSeconds
  const events = detectorAvailable && tripAt != null
    ? [
      { kind: 'leak-detected', timeSeconds: tripAt, source: 'detector' },
      { kind: 'alarm', timeSeconds: tripAt + detectorDelay, source: 'detector' },
      { kind: 'shutdown-command', timeSeconds: tripAt + detectorDelay + shutdownDelay, source: shutdownAvailable ? 'shutdown' : 'unavailable' },
      { kind: 'shutdown-complete', timeSeconds: tripAt + detectorDelay + shutdownDelay, source: shutdownAvailable ? 'shutdown' : 'not-complete' }
    ]
    : []
  const thresholdCrossings = buildThresholdCrossings(independent.series, material.properties.thresholdReferences || [], 'room')
  const lopa = scenario.lopa || {}
  const groups = new Map()
  for (const layer of lopa.ipls || []) {
    const group = String(layer.independentGroup || '')
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(layer.id)
  }
  const independenceViolations = [...groups.entries()]
    .filter(([, layerIds]) => layerIds.length > 1)
    .map(([group, layerIds]) => ({ group, layerIds, reason: 'duplicate-independent-group' }))
  const requiredEvidence = ['release', 'concentration', 'interlock', 'fmea', 'hazop', 'lopa', 'consequence'].map((section) => ({
    sourceRef: 'special-gas-model',
    sourceLocator: `result.${section}`
  }))
  return {
    release: { massFlowKgS, analyticMassFlowKgS: massFlowKgS },
    concentration: {
      releasedMassKg: independent.series.map((item) => item.releasedMassKg),
      massBalanceResidualKg: independent.series.map((item) => item.massBalanceResidualKg),
      timeSeconds: independent.series.map((item) => item.timeSeconds),
      cabinetPpm: independent.series.map((item) => item.cabinetPpm),
      roomPpm: independent.series.map((item) => item.roomPpm)
    },
    thresholdCrossings,
    interlock: { events },
    fmea: { labels: FMEA_LABELS },
    hazop: { labels: HAZOP_LABELS },
    lopa: { independenceViolations },
    evidence: { required: requiredEvidence },
    conclusions: [{ id: 'analytic-release', evidenceRefs: material.references.slice(0, 1) }]
  }
}

export function buildSpecialGasValidationCases() {
  const cases = []
  for (const [prefix, materialId] of Object.entries(MATERIAL_BY_PREFIX)) {
    SCENARIO_TYPES.forEach((scenarioType, index) => {
      const scenario = buildValidationScenario(materialId, scenarioType)
      cases.push({
        caseId: `${prefix}-${String(index + 1).padStart(2, '0')}`,
        materialId,
        scenarioType,
        scenario,
        reference: buildIndependentReference(materialId, scenario)
      })
    })
  }
  return cases
}

export const SPECIAL_GAS_VALIDATION_CASES_24 = Object.freeze(buildSpecialGasValidationCases())
