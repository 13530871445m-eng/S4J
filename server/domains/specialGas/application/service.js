import { createHash, randomUUID as systemRandomUUID } from 'node:crypto'
import { createJobManager } from '../../../services/workbench/jobManager.js'
import { normalizeScenarioInput } from '../../../../shared/domain/specialGas/schemas/scenario.js'
import { validateTelemetryReplay } from '../../../../shared/domain/specialGas/schemas/telemetry.js'
import { evaluateInterlock } from '../calculators/interlockStateMachine.js'
import { buildFmea } from '../calculators/fmeaEngine.js'
import { buildHazop } from '../calculators/hazopEngine.js'
import { evaluateLopa } from '../calculators/lopaEngine.js'
import { buildSpecialGasCausalGraph } from '../calculators/causalGraphBuilder.js'
import { buildEvidenceRecords } from '../evidence/evidenceBuilder.js'
import { SPECIAL_GAS_MODELS } from '../modelCatalog.js'
import { createSpecialGasReportDocx } from '../reports/reportExport.js'

function hash(value) { return createHash('sha256').update(JSON.stringify(value)).digest('hex') }

export function createSpecialGasService({ repository, catalogRegistry, pythonRegistry, jobManager = createJobManager({ concurrency: 1 }), now = () => new Date().toISOString(), randomUUID = systemRandomUUID } = {}) {
  if (!repository || !catalogRegistry || !pythonRegistry) throw new TypeError('special gas service dependencies are required')

  function listMaterials() { return catalogRegistry.listMaterials() }
  function listEquipmentTemplates() { return catalogRegistry.listEquipment() }
  function listScenarios() { return repository.listScenarios() }
  function getAnalysisRun(id) { return repository.getAnalysisRun(id) }
  function listEvidence(runId) { return repository.listEvidence(runId) }

  async function createReport(runId, actor = {}) {
    const run = repository.getAnalysisRun(runId)
    if (!run) throw new Error('分析运行不存在。')
    const scenario = run.scenarioId ? repository.getScenario(run.scenarioId) : null
    const evidence = repository.listEvidence(runId)
    const buffer = await createSpecialGasReportDocx({ run, scenario, evidence, models: SPECIAL_GAS_MODELS, sources: catalogRegistry.listSources() })
    const fileHash = hash(buffer.toString('base64'))
    const reportId = repository.saveReport({ id: randomUUID(), runId, reportType: 'internal', status: 'research', validationStatus: 'research', fileHash, createdBy: actor.userId || actor.id || null })
    return { reportId, filename: `S4J_半导体特气安全分析_${runId}.docx`, buffer, fileHash, validationStatus: 'research' }
  }

  function createScenario(input, actor = {}) {
    const normalized = normalizeScenarioInput(input)
    const material = catalogRegistry.requireMaterial(normalized.materialId)
    const equipment = catalogRegistry.requireEquipment(normalized.equipmentTemplateId)
    const evidenceReadiness = catalogRegistry.resolveEvidenceReadiness([...new Set([...(material.references || []), ...(equipment.references || [])])])
    return repository.createScenario({
      scenarioKey: input.scenarioKey || `${normalized.materialId}:${normalized.equipmentTemplateId}`,
      payload: { ...normalized, evidenceReadiness, catalogSnapshot: { material, equipment } }
    }, { createdBy: actor.userId || actor.id || null, status: 'research' })
  }

  function validateReplay(samples) { return validateTelemetryReplay(samples) }

  function startAnalysis(scenarioId, actor = {}) {
    const scenario = repository.getScenario(scenarioId)
    if (!scenario) {
      const error = new Error(`特气场景不存在: ${scenarioId}`)
      error.code = 'SPECIAL_GAS_SCENARIO_NOT_FOUND'
      throw error
    }
    const input = scenario.input
    const material = catalogRegistry.requireMaterial(input.materialId)
    const equipment = catalogRegistry.requireEquipment(input.equipmentTemplateId)
    const run = repository.createAnalysisRun({ scenarioId: scenario.id, runKind: 'analysis', modelVersion: 'special-gas-v1', inputHash: scenario.inputHash, createdBy: actor.userId || actor.id || null })
    const promise = jobManager.run(`special-gas:${run.id}`, async () => {
      try {
        const si = input.si
        const { leakDiameterM, ...releaseSi } = si
        const pythonPayload = {
          command: 'analyze',
          releasePayload: { ...releaseSi, diameterM: leakDiameterM, gamma: material.properties?.gamma, molarMassKgMol: material.properties?.molarMassKgMol },
          concentrationPayload: {
            cabinetVolumeM3: si.cabinetVolumeM3,
            roomVolumeM3: si.roomVolumeM3,
            exhaustFlowM3S: si.exhaustFlowM3S,
            mixingFlowM3S: Number(input.original?.environment?.mixingFlowM3S || 0.1),
            durationSeconds: Number(input.original?.durationSeconds || 60),
            timeStepSeconds: Number(input.original?.timeStepSeconds || 1),
            molarMassKgMol: material.properties?.molarMassKgMol,
            temperatureK: si.temperatureK,
            pressurePa: si.downstreamPressurePa
          }
        }
        const pythonResult = await pythonRegistry.run('special-gas', pythonPayload, 120000)
        const calculations = pythonResult.result || pythonResult
        const concentration = calculations.concentration || {}
        const series = (concentration.timeSeconds || []).map((time, index) => ({ timeSeconds: time, cabinetPpm: concentration.cabinetPpm?.[index] || 0, roomPpm: concentration.roomPpm?.[index] || 0 }))
        const interlock = evaluateInterlock({ series, ...(input.original?.interlock || {}), detector: input.original?.interlock?.detector || {}, shutdown: input.original?.interlock?.shutdown || {}, ventilation: input.original?.interlock?.ventilation || {} })
        const fmea = buildFmea({ equipment, scenario: input })
        const hazop = buildHazop({ equipment, scenario: input, guidewords: input.original?.hazopGuidewords })
        const lopa = evaluateLopa(input.original?.lopa || {})
        const consequencePayload = { materialId: input.materialId, concentrationPpm: Math.max(...(concentration.roomPpm || [0])), thresholdReferences: material.properties?.thresholdReferences || [] }
        const consequence = pythonResult.consequence || (await pythonRegistry.run('special-gas', { command: 'consequence', payload: consequencePayload })).result
        const evidence = buildEvidenceRecords(run.id, { release: calculations.release, concentration, interlock, fmea, hazop, lopa, consequence }, { randomUUID })
        for (const item of evidence) repository.addEvidence(item)
        const graph = buildSpecialGasCausalGraph({ scenario: input, fmea, hazop, lopa, consequence, evidence })
        const result = { status: 'research', modelVersion: 'special-gas-v1', sourceType: input.telemetry?.sourceType || 'simulation', release: calculations.release, concentration, interlock, fmea, hazop, lopa, consequence, graph, evidenceRefs: evidence.map((item) => item.id), limitations: ['研究级工程分析，结果不代表现场验证或 qualified 发布'] }
        const resultHash = hash(result)
        return repository.updateAnalysisRun(run.id, { status: 'complete', result, resultHash, completedAt: now() })
      } catch (cause) {
        repository.updateAnalysisRun(run.id, { status: 'failed', errorCode: 'CALCULATION_FAILED', errorMessage: cause?.message || String(cause), completedAt: now() })
        throw cause
      }
    })
    return { runId: run.id, promise }
  }

  return Object.freeze({ listMaterials, listEquipmentTemplates, listScenarios, validateTelemetryReplay: validateReplay, createScenario, startAnalysis, getAnalysisRun, listEvidence, createReport })
}
