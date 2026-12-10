import { getDemoScenarioById } from '../../../shared/config/demoScenarioCatalog.js'
import { ACCIDENT_TYPE_DEFINITIONS } from '../../../shared/config/scenarioAnalysisConfig.js'
import { getSupportedAccidentTypes, resolveAccidentType, selectCoveredCases } from './caseCoverage.js'
import { ScenarioInputError, normalizeScenarioText } from './evidence.js'
import { evaluateTrace } from './reconstruction.js'

function getSnapshotSensors(payload) {
  return Array.isArray(payload?.snapshot?.sensors) ? payload.snapshot.sensors : []
}

function getExplicitPotentialTypeIds(payload) {
  const types = Array.isArray(payload?.context?.potentialAccidentTypes) ? payload.context.potentialAccidentTypes : []
  if (types.length === 0) throw new ScenarioInputError('missing_potential_accident_types')
  return [...new Set(types.map((type) => resolveAccidentType(type)?.id || ACCIDENT_TYPE_DEFINITIONS
    .find((definition) => definition.id === normalizeScenarioText(type))?.id).filter(Boolean))]
}

function inferVisibleNodes(candidateChains, accidents) {
  const casesById = new Map((Array.isArray(accidents) ? accidents : []).map((caseItem) => [caseItem.id, caseItem]))
  return candidateChains.map((chain) => ({
    ...chain,
    layers: chain.layers.map((layer) => ({
      ...layer,
      nodes: layer.nodes.map((node) => ({
        ...node,
        evidenceKind: node.caseIds.length > 0 && node.caseIds.every((caseId) =>
          Array.isArray(casesById.get(caseId)?.accimapCauses) && casesById.get(caseId).accimapCauses.includes(node.causeNum))
          ? 'inferred'
          : node.evidenceKind
      }))
    }))
  }))
}

export function evaluateWarning({ payload, accidents, caseLibrarySignature }) {
  const scenario = getDemoScenarioById(normalizeScenarioText(payload?.scenarioId))
  if (!scenario) throw new ScenarioInputError('invalid_scenario_id')
  const potentialTypeIds = getExplicitPotentialTypeIds(payload)
  const knownSensorIds = new Set(scenario.sensorKeyframes.flatMap((frame) => frame.sensors.map((sensor) => sensor.sensorId)))
  const samples = getSnapshotSensors(payload)
  for (const sample of samples) {
    if (!knownSensorIds.has(sample?.sensorId)) throw new ScenarioInputError('invalid_sensor_id')
  }

  const abnormalSamples = samples.filter((sample) => sample.status === 'warning' || sample.status === 'critical')
  if (abnormalSamples.length === 0) return { status: 'normal', candidateChains: [] }

  const supportedTypeIds = new Set(getSupportedAccidentTypes(accidents).map((type) => type.id))
  const coveredTypeIds = potentialTypeIds.filter((typeId) => supportedTypeIds.has(typeId) &&
    selectCoveredCases(accidents, { observedAccidentTypes: [typeId] }).status === 'ok')
  if (coveredTypeIds.length === 0) return { status: 'abnormal_insufficient_evidence', candidateChains: [] }

  const trace = evaluateTrace({
    payload: { observedAccidentTypes: coveredTypeIds, answers: [] },
    accidents,
    caseLibrarySignature
  })
  if (trace.status === 'case_coverage_insufficient') return { status: 'abnormal_insufficient_evidence', candidateChains: [] }
  return {
    status: 'prediction',
    candidateChains: inferVisibleNodes(trace.candidateChains, accidents),
    meta: { ...trace.meta, observedSensorIds: abnormalSamples.map((sample) => sample.sensorId) }
  }
}
