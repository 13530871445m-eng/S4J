import { createHash, randomUUID as systemRandomUUID } from 'node:crypto'
import { createJobManager } from '../../../services/workbench/jobManager.js'
import { normalizeScenarioInput } from '../../../../shared/domain/specialGas/schemas/scenario.js'
import { validateTelemetryReplay } from '../../../../shared/domain/specialGas/schemas/telemetry.js'
import { evaluateInterlock } from '../calculators/interlockStateMachine.js'
import { buildFmea } from '../calculators/fmeaEngine.js'
import { buildHazop } from '../calculators/hazopEngine.js'
import { evaluateLopa } from '../calculators/lopaEngine.js'
import { resolveCabinetLopa } from '../../../../shared/domain/specialGas/defaultCabinetLopa.js'
import { mergeTradeoffScans } from '../../../../shared/domain/specialGas/interlockTradeoffRanking.js'
import { buildSpecialGasCausalGraph } from '../calculators/causalGraphBuilder.js'
import { buildEvidenceRecords } from '../evidence/evidenceBuilder.js'
import { SPECIAL_GAS_MODELS } from '../modelCatalog.js'
import { createSpecialGasReportDocx } from '../reports/reportExport.js'
import { createSpecialGasReportPdf } from '../reports/reportPdf.js'
import { renderConcentrationPng, seriesFromRun } from '../reports/concentrationPng.js'
import { evaluateComplianceRules } from '../../../../shared/domain/specialGas/complianceRules.js'

function hash(value) { return createHash('sha256').update(JSON.stringify(value)).digest('hex') }

function buildConclusions({ release, concentration, interlock, hazop, lopa, consequence, evidence }) {
  const evidenceRefs = (evidence || []).map((item) => item.id).filter(Boolean)
  const refs = evidenceRefs.length > 0 ? evidenceRefs : ['special-gas-model']
  const conclusions = [
    {
      id: 'release-regime',
      text: `释放流态为 ${release?.flowRegime || 'unknown'}，质量流率 ${Number(release?.massFlowKgS || 0).toExponential(3)} kg/s。`,
      evidenceRefs: refs
    },
    {
      id: 'mass-balance',
      text: `浓度积分终点质量守恒残差为 ${Number(concentration?.massBalanceResidualKg?.at?.(-1) ?? concentration?.massBalanceResidualKg?.[concentration.massBalanceResidualKg.length - 1] ?? 0).toExponential(3)} kg。`,
      evidenceRefs: refs
    },
    {
      id: 'interlock-sequence',
      text: interlock?.triggered ? '联锁四阶段序列已根据探测阈值生成。' : '时间窗内未触发联锁切源。',
      evidenceRefs: refs
    }
  ]
  if ((hazop?.deviations || []).length > 0) {
    conclusions.push({ id: 'hazop-coverage', text: `HAZOP 生成 ${hazop.deviations.length} 条带来源定位的偏差。`, evidenceRefs: refs })
  }
  if (lopa?.status === 'invalid-independence') {
    conclusions.push({ id: 'lopa-independence', text: 'LOPA 检出保护层独立性冲突，已拒绝风险折减。', evidenceRefs: refs })
  }
  if (consequence?.status) {
    conclusions.push({ id: 'consequence-status', text: `后果评估状态为 ${consequence.status}。`, evidenceRefs: refs })
  }
  return conclusions
}

function saturationTemperatureK(material, pressurePa) {
  const boiling = Number(material?.properties?.boilingPointK)
  const hv = Number(material?.properties?.heatOfVaporizationJKg)
  const molar = Number(material?.properties?.molarMassKgMol)
  if (!(boiling > 0) || !(hv > 0) || !(molar > 0) || !(pressurePa > 0)) return null
  const rSpecific = 8.314462618 / molar
  const value = 1 / (1 / boiling - (rSpecific / hv) * Math.log(pressurePa / 101325))
  return Number.isFinite(value) && value > 0 ? value : null
}

function saturationPressurePa(material, temperatureK) {
  const boiling = Number(material?.properties?.boilingPointK)
  const hv = Number(material?.properties?.heatOfVaporizationJKg)
  const molar = Number(material?.properties?.molarMassKgMol)
  if (!(boiling > 0) || !(hv > 0) || !(molar > 0) || !(temperatureK > 0)) return null
  const rSpecific = 8.314462618 / molar
  const value = 101325 * Math.exp((hv / rSpecific) * (1 / boiling - 1 / temperatureK))
  return Number.isFinite(value) && value > 0 ? value : null
}

function resolveDefaultDetectorThresholdPpm(material) {
  const refs = material?.properties?.thresholdReferences || []
  const positiveThresholds = refs
    .map((item) => Number(item?.valuePpm))
    .filter((value) => Number.isFinite(value) && value > 0)
  if (positiveThresholds.length > 0) return Math.min(...positiveThresholds)
  const exposureRef = Number(material?.properties?.exposure?.referencePpm)
  if (Number.isFinite(exposureRef) && exposureRef > 0) return exposureRef
  const lflFraction = Number(material?.properties?.flammability?.lowerVolumeFraction)
  if (Number.isFinite(lflFraction) && lflFraction > 0) return lflFraction * 1_000_000 * 0.25
  return undefined
}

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
    const compareSelected = !Array.isArray(actor.sections) || actor.sections.includes('compare')
    const compareRun = actor.compareRunId && compareSelected ? repository.getAnalysisRun(actor.compareRunId) : null
    const relatedCases = typeof repository.listCaseEvidenceLinks === 'function'
      ? repository.listCaseEvidenceLinks(runId).map((item) => ({ accidentId: item.accidentExternalId || item.accident_external_id, title: item.payload?.title || item.accidentExternalId }))
      : []
    const chartPng = actor.chartPng || renderConcentrationPng({ series: seriesFromRun(run), events: run.result?.interlock?.events || [] })
    const format = actor.format === 'pdf' ? 'pdf' : 'docx'
    const payload = {
      run,
      compareRun,
      scenario,
      evidence,
      models: SPECIAL_GAS_MODELS,
      sources: catalogRegistry.listSources(),
      relatedCases,
      sections: actor.sections,
      chartPng
    }
    const buffer = format === 'pdf' ? await createSpecialGasReportPdf(payload) : await createSpecialGasReportDocx(payload)
    const fileHash = hash(buffer.toString('base64'))
    const reportId = repository.saveReport({ id: randomUUID(), runId, reportType: 'internal', status: 'research', validationStatus: 'research', fileHash, createdBy: actor.userId || actor.id || null })
    return { reportId, filename: `S4J_半导体特气安全分析_${runId}.${format}`, buffer, fileHash, validationStatus: 'research', format }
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
    const modelVersion = input.schemaVersion === 'special-gas-scenario-v2' ? 'special-gas-v2' : 'special-gas-v1'
    const run = repository.createAnalysisRun({ scenarioId: scenario.id, runKind: 'analysis', modelVersion, inputHash: scenario.inputHash, createdBy: actor.userId || actor.id || null })
    const promise = jobManager.run(`special-gas:${run.id}`, async () => {
      try {
        const si = input.si
        const { leakDiameterM, ...releaseSi } = si
        const barriersSi = si.barriers || {}
        const interlockInput = input.original?.interlock || {}
        const defaultThresholdPpm = resolveDefaultDetectorThresholdPpm(material)
        const policy = input.interlockPolicy || input.original?.interlockPolicy || {}
        const storagePhase = input.storage?.phase || input.original?.storage?.phase || material.properties?.storagePhase || 'gas'
        const requestedMode = input.original?.releaseMode || input.original?.mode
        let releaseMode = requestedMode || ((storagePhase === 'liquefied' || storagePhase === 'two-phase') ? 'two-phase' : 'steady')
        let releaseModeFallback = null
        if (releaseMode === 'two-phase') {
          const saturationK = saturationTemperatureK(material, si.upstreamPressurePa)
          if (saturationK === null) {
            releaseModeFallback = '物料缺少液化饱和参数，两相闪蒸不成立，已回退为气相稳态释放。'
            releaseMode = 'steady'
          } else if (si.temperatureK > saturationK * (1 + 1e-6)) {
            releaseModeFallback = `上游压力在 ${Number(si.temperatureK)} K 下低于饱和蒸气压（T_sat=${saturationK.toFixed(2)} K），液化状态不成立，已回退为气相稳态释放。`
            releaseMode = 'steady'
          }
        }
        const pythonPayload = {
          command: 'analyze',
          releasePayload: {
            ...releaseSi,
            diameterM: leakDiameterM,
            gamma: material.properties?.gamma,
            molarMassKgMol: material.properties?.molarMassKgMol,
            mode: releaseMode,
            rfoDiameterM: input.original?.leak?.rfoDiameterM ?? input.original?.rfoDiameterM,
            cylinderVolumeM3: input.original?.cylinderVolumeM3 ?? input.original?.leak?.cylinderVolumeM3,
            fillFraction: input.storage?.fillFraction ?? input.original?.storage?.fillFraction ?? null,
            compressibilityZ: input.original?.compressibilityZ ?? 1,
            durationSeconds: Number(input.original?.durationSeconds || 60),
            timeStepSeconds: Number(input.original?.timeStepSeconds || 1),
            boilingPointK: material.properties?.boilingPointK,
            liquidDensityKgM3: material.properties?.liquidDensityKgM3,
            liquidHeatCapacityJKgK: material.properties?.liquidHeatCapacityJKgK,
            heatOfVaporizationJKg: material.properties?.heatOfVaporizationJKg,
            aerosolEvaporationFraction: Number(input.original?.aerosolEvaporationFraction ?? 1)
          },
          concentrationPayload: {
            cabinetVolumeM3: si.cabinetVolumeM3,
            roomVolumeM3: si.roomVolumeM3,
            exhaustFlowM3S: si.exhaustFlowM3S,
            levFlowM3S: input.original?.environment?.levFlowM3S ?? si.exhaustFlowM3S,
            roomExhaustFlowM3S: Number(input.original?.environment?.roomExhaustFlowM3S || 0),
            mixingFlowM3S: Number(input.original?.environment?.mixingFlowM3S || 0.1),
            durationSeconds: Number(input.original?.durationSeconds || 60),
            timeStepSeconds: Number(input.original?.timeStepSeconds || 1),
            molarMassKgMol: material.properties?.molarMassKgMol,
            temperatureK: si.temperatureK,
            pressurePa: si.downstreamPressurePa,
            detectorDelaySeconds: Number(barriersSi.detectorDelaySeconds ?? 0),
            shutdownDelaySeconds: Number(barriersSi.shutdownDelaySeconds ?? 0),
            shutdownCompletionDelaySeconds: Number(interlockInput.shutdown?.completionDelaySeconds || 0),
            tailGasRemovalEfficiency: Number(barriersSi.tailGasRemovalEfficiency ?? 0),
            detectorThresholdPpm: interlockInput.detector?.thresholdPpm ?? defaultThresholdPpm,
            detectorAvailable: interlockInput.detector?.available !== false,
            shutdownAvailable: interlockInput.shutdown?.available !== false,
            voting: policy.voting || interlockInput.voting || '1oo1',
            detectorCount: policy.detectorCount || interlockInput.detectorCount
          }
        }
        const pythonResult = await pythonRegistry.run('special-gas', pythonPayload, 120000)
        const calculations = pythonResult.result || pythonResult
        const concentration = calculations.concentration || {}
        const series = (concentration.timeSeconds || []).map((time, index) => ({
          timeSeconds: time,
          cabinetPpm: concentration.cabinetPpm?.[index] || 0,
          roomPpm: concentration.roomPpm?.[index] || 0
        }))

        const detectorConfig = {
          thresholdPpm: defaultThresholdPpm,
          responseDelaySeconds: Number(barriersSi.detectorDelaySeconds ?? 0),
          ...(interlockInput.detector || {})
        }
        if (detectorConfig.thresholdPpm === undefined || detectorConfig.thresholdPpm === null || detectorConfig.thresholdPpm === '') {
          detectorConfig.thresholdPpm = defaultThresholdPpm
        }
        const shutdownConfig = {
          delaySeconds: Number(barriersSi.shutdownDelaySeconds ?? 0),
          completionDelaySeconds: 0,
          available: true,
          ...(interlockInput.shutdown || {})
        }
        const ventilationConfig = {
          available: si.exhaustFlowM3S > 0,
          exhaustFlowM3S: si.exhaustFlowM3S,
          tailGasRemovalEfficiency: Number(barriersSi.tailGasRemovalEfficiency ?? 0),
          ...(interlockInput.ventilation || {})
        }
        const interlock = evaluateInterlock({
          series,
          ...interlockInput,
          detector: detectorConfig,
          shutdown: shutdownConfig,
          ventilation: ventilationConfig,
          voting: policy.voting || interlockInput.voting || '1oo1',
          detectorCount: policy.detectorCount || interlockInput.detectorCount
        })

        const catalogSourceIds = [...new Set([...(material.references || []), ...(equipment.references || [])])]
        const resolvedSources = catalogSourceIds.length > 0 ? catalogRegistry.requireSources(catalogSourceIds) : []
        const scenarioWithEvidence = {
          ...input,
          evidence: Array.isArray(input.original?.evidence) && input.original.evidence.length > 0
            ? input.original.evidence
            : resolvedSources.map((src) => ({ id: src.id, sourceRef: src.id, sourceLocator: src.locator || src.title })),
          evidenceRefs: catalogSourceIds
        }

        const fmea = buildFmea({ equipment, scenario: scenarioWithEvidence })
        const hazop = buildHazop({ equipment, scenario: scenarioWithEvidence, guidewords: input.original?.hazopGuidewords })
        const lopa = evaluateLopa(resolveCabinetLopa(input.original?.lopa))

        const consequenceZone = input.original?.consequenceZone || 'room'
        const zoneSeriesValues = consequenceZone === 'cabinet'
          ? (concentration.cabinetPpm || [0])
          : (concentration.roomPpm || [0])
        const consequencePayload = {
          materialId: input.materialId,
          zone: consequenceZone,
          series,
          concentrationPpm: Math.max(...(zoneSeriesValues.length ? zoneSeriesValues : [0])),
          thresholdReferences: input.original?.thresholdReferences || material.properties?.thresholdReferences || [],
          aeglTables: material.properties?.aeglTables,
          aegl1: material.properties?.exposure?.aegl1,
          pyrophoric: material.properties?.pyrophoric === true,
          lflPpm: material.properties?.flammability?.lowerVolumeFraction ? material.properties.flammability.lowerVolumeFraction * 1_000_000 : undefined,
          lowerVolumeFraction: material.properties?.flammability?.lowerVolumeFraction,
          molarMassKgMol: material.properties?.molarMassKgMol,
          temperatureK: si.temperatureK,
          pressurePa: si.downstreamPressurePa,
          probit: input.original?.probit || material.properties?.probit
        }
        const consequence = pythonResult.consequence || (await pythonRegistry.run('special-gas', { command: 'consequence', payload: consequencePayload })).result
        const compliance = evaluateComplianceRules({ scenario: input, material, equipment, release: calculations.release, interlock })
        let tradeoff = null
        try {
          const tradeoffResult = await pythonRegistry.run('special-gas', {
            command: 'tradeoff',
            payload: {
              series,
              thresholdPpm: detectorConfig.thresholdPpm,
              detectorDelaySeconds: detectorConfig.responseDelaySeconds,
              detectorLocations: input.detectorLocations || input.original?.detectorLocations || ['cabinet-exhaust', 'cabinet-interior', 'room'],
              locationDelaySeconds: input.original?.locationDelaySeconds || input.original?.detectorLocationDelaySeconds || undefined
            }
          })
          tradeoff = tradeoffResult.result || tradeoffResult
        } catch {
          tradeoff = { status: 'unavailable', limitations: ['联锁权衡扫描未完成'] }
        }
        const evidence = buildEvidenceRecords(run.id, { release: calculations.release, concentration, interlock, fmea, hazop, lopa, consequence }, { randomUUID })
        for (const item of evidence) repository.addEvidence(item)
        const graph = buildSpecialGasCausalGraph({ scenario: input, interlock, fmea, hazop, lopa, consequence, evidence })
        const conclusions = buildConclusions({ release: calculations.release, concentration, interlock, fmea, hazop, lopa, consequence, evidence })
        const limitations = ['研究级工程分析，结果不代表现场验证或 qualified 发布']
        if (releaseModeFallback) limitations.unshift(releaseModeFallback)
        const result = { status: 'research', modelVersion, sourceType: input.telemetry?.sourceType || 'simulation', release: calculations.release, concentration, interlock, fmea, hazop, lopa, consequence, compliance, tradeoff, graph, conclusions, evidenceRefs: evidence.map((item) => item.id), limitations }
        const resultHash = hash(result)
        return repository.updateAnalysisRun(run.id, { status: 'complete', result, resultHash, completedAt: now() })
      } catch (cause) {
        const rawMessage = cause?.message || String(cause)
        const pythonUnavailable = /ENOENT|No usable Python|Python sidecar|spawn\s+.*python|python.*(?:not found|unavailable)/i.test(rawMessage)
        const errorMessage = pythonUnavailable
          ? `Python 算法运行时不可用，特气计算未能完成。请检查本地 Python 依赖或 S4J_PYTHON_PATH。明细：${rawMessage}`
          : rawMessage
        repository.updateAnalysisRun(run.id, { status: 'failed', errorCode: 'CALCULATION_FAILED', errorMessage, completedAt: now() })
        throw cause
      }
    })
    return { runId: run.id, promise }
  }

  async function runTradeoff(runId, body = {}) {
    const run = repository.getAnalysisRun(runId)
    if (!run) {
      const error = new Error('分析运行不存在。')
      error.code = 'SPECIAL_GAS_RUN_NOT_FOUND'
      throw error
    }
    const concentration = run.result?.concentration || {}
    const series = (concentration.timeSeconds || []).map((time, index) => ({
      timeSeconds: time,
      cabinetPpm: concentration.cabinetPpm?.[index] || 0,
      roomPpm: concentration.roomPpm?.[index] || 0
    }))
    const scenario = run.scenarioId ? repository.getScenario(run.scenarioId) : null
    const storedDelay = run.result?.interlock?.responseDelaySeconds
      ?? scenario?.input?.si?.barriers?.detectorDelaySeconds
      ?? scenario?.input?.original?.barriers?.detectorDelaySeconds
      ?? 0
    const storedLocationDelays = scenario?.input?.original?.locationDelaySeconds
      ?? scenario?.input?.original?.detectorLocationDelaySeconds
    const pythonResult = await pythonRegistry.run('special-gas', {
      command: 'tradeoff',
      payload: {
        series,
        thresholdPpm: body.thresholdPpm || run.result?.interlock?.thresholdPpm,
        detectorDelaySeconds: body.detectorDelaySeconds ?? storedDelay,
        detectorLocations: body.detectorLocations,
        votingPolicies: body.votingPolicies,
        locationDelaySeconds: body.locationDelaySeconds ?? storedLocationDelays
      }
    })
    const incoming = pythonResult.result || pythonResult
    const latest = repository.getAnalysisRun(runId) || run
    const baseResult = latest.result || {}
    const merged = mergeTradeoffScans(baseResult.tradeoff || null, incoming)
    const updatedResult = {
      ...baseResult,
      tradeoff: merged,
      postAnalysis: { ...(baseResult.postAnalysis || {}), tradeoffUpdatedAt: now() }
    }
    if (!updatedResult.baseResultHash && latest.resultHash) updatedResult.baseResultHash = latest.resultHash
    repository.updateAnalysisRun(runId, { result: updatedResult, resultHash: hash(updatedResult) })
    return merged
  }

  async function runUncertainty(runId, body = {}) {
    const run = repository.getAnalysisRun(runId)
    if (!run) {
      const error = new Error('分析运行不存在')
      error.code = 'SPECIAL_GAS_RUN_NOT_FOUND'
      throw error
    }
    if (!['complete', 'partial'].includes(run.status) || !run.result?.release) {
      const error = new Error('只有已完成的分析运行才能执行不确定性分析。')
      error.code = 'SPECIAL_GAS_RUN_NOT_COMPLETE'
      throw error
    }
    const scenario = run.scenarioId ? repository.getScenario(run.scenarioId) : null
    const input = scenario?.input || {}
    const material = input.materialId ? catalogRegistry.requireMaterial(input.materialId) : null
    const si = input.si || {}
    const original = input.original || {}
    const cylinderVolumeM3 = original.cylinderVolumeM3 ?? original.leak?.cylinderVolumeM3
    const rawRfo = original.leak?.rfoDiameterM ?? original.rfoDiameterM
    const rfoDiameterM = Number(rawRfo) > 0 ? Number(rawRfo) : null
    const leakDiameterM = Number(si.leakDiameterM)
    const effectiveDiameterM = rfoDiameterM ? Math.min(leakDiameterM, rfoDiameterM) : leakDiameterM
    const releaseMode = run.result?.release?.mode
    const transientReady = releaseMode === 'transient' && Number(cylinderVolumeM3) > 0
    const twoPhaseReady = releaseMode === 'two-phase' && material?.properties?.boilingPointK > 0
    const baseline = {
      upstreamPressurePa: si.upstreamPressurePa,
      downstreamPressurePa: si.downstreamPressurePa,
      temperatureK: si.temperatureK,
      diameterM: effectiveDiameterM,
      dischargeCoefficient: si.dischargeCoefficient,
      gamma: material?.properties?.gamma,
      molarMassKgMol: material?.properties?.molarMassKgMol,
      mode: transientReady ? 'transient' : (twoPhaseReady ? 'two-phase' : 'steady')
    }
    if (rfoDiameterM) baseline.rfoDiameterM = rfoDiameterM
    if (transientReady) {
      Object.assign(baseline, {
        cylinderVolumeM3: Number(cylinderVolumeM3),
        compressibilityZ: Number(original.compressibilityZ ?? 1),
        durationSeconds: Number(original.durationSeconds || 60),
        timeStepSeconds: Number(original.timeStepSeconds || 1)
      })
    }
    if (twoPhaseReady) {
      Object.assign(baseline, {
        boilingPointK: material.properties.boilingPointK,
        liquidDensityKgM3: material.properties.liquidDensityKgM3,
        liquidHeatCapacityJKgK: material.properties.liquidHeatCapacityJKgK,
        heatOfVaporizationJKg: material.properties.heatOfVaporizationJKg
      })
    }
    if (!(baseline.diameterM > 0) || !(baseline.upstreamPressurePa > 0)) {
      const error = new Error('运行缺少可用的释放基线参数，无法执行不确定性分析。')
      error.code = 'SPECIAL_GAS_UNCERTAINTY_BASELINE_REQUIRED'
      throw error
    }
    const spread = (value, fraction = 0.1) => [value * (1 - fraction), value * (1 + fraction)]
    let upstreamRange = spread(baseline.upstreamPressurePa)
    if (baseline.mode === 'two-phase') {
      const saturationPressure = saturationPressurePa(material, baseline.temperatureK)
      if (saturationPressure !== null) {
        // Keep every default draw on the compressed/saturated-liquid side of the saturation curve.
        const lower = Math.max(baseline.upstreamPressurePa * 0.9, saturationPressure * 1.02)
        const upper = Math.max(baseline.upstreamPressurePa * 1.1, lower * 1.15)
        upstreamRange = [lower, upper]
      }
    }
    const ranges = body.ranges && typeof body.ranges === 'object'
      ? body.ranges
      : {
          diameterM: spread(baseline.diameterM),
          upstreamPressurePa: upstreamRange
        }
    const rawIterations = Number(body.iterations ?? 128)
    const iterations = Number.isFinite(rawIterations) ? Math.min(Math.max(Math.trunc(rawIterations), 8), 1024) : 128
    const rawSeed = Number(body.seed ?? 20260714)
    const seed = Number.isFinite(rawSeed) ? Math.trunc(rawSeed) : 20260714
    const pythonResult = await pythonRegistry.run('special-gas', {
      command: 'uncertainty-v2',
      iterations,
      seed,
      payload: { target: 'release', baseline, ranges }
    })
    const result = pythonResult.result || pythonResult
    const latest = repository.getAnalysisRun(runId) || run
    const baseResult = latest.result || {}
    const updatedResult = {
      ...baseResult,
      uncertainty: result,
      postAnalysis: { ...(baseResult.postAnalysis || {}), uncertaintyUpdatedAt: now() }
    }
    if (!updatedResult.baseResultHash && latest.resultHash) updatedResult.baseResultHash = latest.resultHash
    repository.updateAnalysisRun(runId, { result: updatedResult, resultHash: hash(updatedResult) })
    return result
  }

  return Object.freeze({ listMaterials, listEquipmentTemplates, listScenarios, validateTelemetryReplay: validateReplay, createScenario, startAnalysis, getAnalysisRun, listEvidence, createReport, runTradeoff, runUncertainty })
}
