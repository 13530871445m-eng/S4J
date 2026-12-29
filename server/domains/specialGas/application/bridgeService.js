import { randomUUID as systemRandomUUID } from 'node:crypto'
import { isFindingKind } from '../../../../shared/domain/specialGas/bridgeContract.js'
import { isHeuristicBackfillRecord } from '../../../../shared/services/heuristicBackfill.js'
import { retrieveSimilarCases } from '../../../services/workbench/retrievalService.js'

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function text(value) {
  return String(value ?? '').trim()
}

function findingFromRun(run, findingKind, findingRef) {
  const result = run?.result || {}
  if (findingKind === 'fmea') {
    return (result.fmea?.rows || []).find((row) => String(row.id) === findingRef) || null
  }
  if (findingKind === 'hazop') {
    return (result.hazop?.deviations || []).find((row) => String(row.id) === findingRef) || null
  }
  if (findingKind === 'lopa-gap') {
    const lopa = result.lopa || {}
    if (findingRef === 'lopa' || findingRef === String(lopa.status || '')) return lopa
    return (lopa.independenceViolations || []).find((item, index) => String(item.group || `gap-${index + 1}`) === findingRef) || null
  }
  if (findingKind === 'interlock') return result.interlock || null
  if (findingKind === 'consequence') return result.consequence || null
  if (findingKind === 'rule-check') return result.ruleCheck || result.hazop || null
  return null
}

function snapshotFinding(run, findingKind, findingRef, finding) {
  return {
    runId: run.id,
    findingKind,
    findingRef,
    finding,
    modelVersion: run.modelVersion,
    resultHash: run.resultHash,
    capturedAt: run.completedAt || run.startedAt
  }
}

function queryAccidentFromRun(run, scenario) {
  const input = scenario?.input || {}
  const materialId = input.materialId || ''
  const equipmentId = input.equipmentTemplateId || ''
  const hazopText = (run.result?.hazop?.deviations || []).map((item) => item.deviation).join('；')
  return {
    id: `special-gas-run:${run.id}`,
    事故名称: `${materialId || '特气'} ${equipmentId || '气柜'} 泄漏情景`,
    事故类型: '泄漏',
    工艺设备: equipmentId || '气柜',
    工艺操作: '气体输送',
    运营阶段: '运行',
    化工工艺: materialId,
    行业: '半导体',
    直接原因: hazopText || '特气泄漏',
    事故经过: `${materialId} ${equipmentId}`.trim()
  }
}

export function createSpecialGasBridgeService({
  repository,
  accidentCuration,
  saveRiskPoint,
  getAllAccidents = () => [],
  retrieve = retrieveSimilarCases,
  now = () => new Date().toISOString(),
  randomUUID = systemRandomUUID
} = {}) {
  if (!repository || !accidentCuration || typeof saveRiskPoint !== 'function') {
    throw new TypeError('special gas bridge service dependencies are required')
  }

  function requireCompletedRun(runId) {
    const run = repository.getAnalysisRun(runId)
    if (!run) throw fail('SPECIAL_GAS_RUN_NOT_FOUND', '分析运行不存在。')
    if (run.status !== 'complete') throw fail('SPECIAL_GAS_RUN_INCOMPLETE', '分析运行尚未完成，不能转入台账。')
    return run
  }

  function requireFinding(run, input) {
    const findingKind = text(input.findingKind)
    const findingRef = text(input.findingRef)
    if (!isFindingKind(findingKind) || !findingRef) throw fail('INVALID_FINDING_REF', '必须提供有效的 findingKind 与 findingRef。')
    const finding = findingFromRun(run, findingKind, findingRef)
    if (!finding) throw fail('FINDING_NOT_FOUND', '分析运行中不存在对应发现项。')
    return { findingKind, findingRef, finding }
  }

  async function promoteRiskPoint(runId, input = {}, actor = {}) {
    const run = requireCompletedRun(runId)
    const { findingKind, findingRef, finding } = requireFinding(run, input)
    const existing = repository.getFindingLink({ runId: run.id, findingKind, findingRef, targetType: 'risk-point' })
    if (existing) {
      return { created: false, idempotent: true, link: existing, riskPoint: existing.snapshot?.riskPoint || { id: existing.targetId } }
    }
    const snapshot = snapshotFinding(run, findingKind, findingRef, finding)
    const riskPointId = text(input.riskPointId) || `sg-${run.id}-${findingKind}-${findingRef}`.replace(/[^A-Za-z0-9._:-]/g, '-').slice(0, 80)
    const riskPoint = saveRiskPoint({
      id: riskPointId,
      name: text(input.name) || `${findingKind}:${findingRef}`,
      sourceDomain: 'special-gas',
      sourceRefId: run.id,
      findingKind,
      findingRef,
      snapshot,
      createdAt: now()
    })
    const link = repository.saveFindingLink({
      id: randomUUID(),
      runId: run.id,
      findingKind,
      findingRef,
      targetType: 'risk-point',
      targetId: riskPoint.id,
      snapshot: { ...snapshot, riskPoint },
      createdBy: actor.userId || actor.id || null
    })
    return { created: true, idempotent: false, link, riskPoint }
  }

  async function promoteMeasure(runId, input = {}, actor = {}) {
    const run = requireCompletedRun(runId)
    const { findingKind, findingRef, finding } = requireFinding(run, input)
    const existing = repository.getFindingLink({ runId: run.id, findingKind, findingRef, targetType: 'measure' })
    if (existing) {
      return { created: false, idempotent: true, link: existing, measure: accidentCuration.getMeasure(existing.targetId) }
    }
    const accidentId = input.accidentId === undefined || input.accidentId === null || text(input.accidentId) === ''
      ? null
      : text(input.accidentId)
    const snapshot = snapshotFinding(run, findingKind, findingRef, finding)
    const measure = accidentCuration.saveMeasure(accidentId, {
      measureType: text(input.measureType) || '工程技术',
      content: text(input.content) || `${findingKind} ${findingRef} 整改`,
      responsible: input.responsible,
      dueDate: input.dueDate,
      status: text(input.status) || '待办',
      sourceDomain: 'special-gas',
      sourceRefId: run.id,
      findingLinkId: null
    })
    const link = repository.saveFindingLink({
      id: randomUUID(),
      runId: run.id,
      findingKind,
      findingRef,
      targetType: 'measure',
      targetId: measure.id,
      snapshot: { ...snapshot, measureId: measure.id },
      createdBy: actor.userId || actor.id || null
    })
    const linked = accidentCuration.updateMeasureById(measure.id, { findingLinkId: link.id })
    return { created: true, idempotent: false, link, measure: linked }
  }

  async function listRelatedCases(runId, { limit = 5 } = {}) {
    const run = repository.getAnalysisRun(runId)
    if (!run) throw fail('SPECIAL_GAS_RUN_NOT_FOUND', '分析运行不存在。')
    const scenario = run.scenarioId ? repository.getScenario(run.scenarioId) : null
    const accidents = (getAllAccidents() || []).filter((item) => !isHeuristicBackfillRecord(item))
    const retrieved = await retrieve(queryAccidentFromRun(run, scenario), accidents, { limit: Math.max(1, Math.min(20, Number(limit) || 5)) })
    const items = (retrieved.items || [])
      .filter((item) => !isHeuristicBackfillRecord(item) && !isHeuristicBackfillRecord(item.accident || item))
      .slice(0, Math.max(1, Math.min(20, Number(limit) || 5)))
      .map((item) => ({
        accidentId: String(item.accidentId || item.id || item.accident?.id || ''),
        score: item.similarityScore ?? item.score ?? null,
        title: item.title || item.name || item.accident?.事故名称 || item.事故名称 || '',
        accident: item.accident || null
      }))
      .filter((item) => item.accidentId)
    for (const item of items) {
      repository.saveCaseEvidenceLink({
        runId: run.id,
        accidentExternalId: item.accidentId,
        linkSource: 'related-cases',
        payload: { score: item.score, title: item.title }
      })
    }
    return {
      runId: run.id,
      items,
      excludedHeuristicBackfill: true,
      method: retrieved.method || 'hybrid'
    }
  }

  function listMeasures(filters = {}) {
    return accidentCuration.listAllMeasures(filters)
  }

  function updateMeasure(id, input = {}) {
    const updated = accidentCuration.updateMeasureById(id, input)
    if (!updated) throw fail('MEASURE_NOT_FOUND', '整改措施不存在。')
    return updated
  }

  return Object.freeze({
    promoteRiskPoint,
    promoteMeasure,
    listRelatedCases,
    listMeasures,
    updateMeasure
  })
}
