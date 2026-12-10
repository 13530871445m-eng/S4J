import { randomUUID as systemRandomUUID } from 'node:crypto'
import { createJobManager } from '../../../services/workbench/jobManager.js'
import { freezeSpecialGasProject } from './freeze.js'
import {
  aggregateSpecialGasValidation,
  DEFAULT_SPECIAL_GAS_VALIDATION_THRESHOLDS,
  SPECIAL_GAS_METRIC_KEYS,
  computeSpecialGasCaseMetrics
} from './metrics.js'
import { buildSpecialGasValidationReport } from './report.js'

export const VALIDATION_THRESHOLDS = DEFAULT_SPECIAL_GAS_VALIDATION_THRESHOLDS

function readiness(fixture) {
  const rounds = fixture.rounds || []
  if (rounds.length !== 2 || !rounds.some((round) => round.roundKey === 'round-a') || !rounds.some((round) => round.roundKey === 'round-b') || rounds.some((round) => Number(round.caseCount) !== 24)) return false
  if (rounds[0].fileHash === rounds[1].fileHash || rounds.some((round) => round.handbookHash !== fixture.handbookHash)) return false
  if (!fixture.frozen || !fixture.frozenSnapshot?.frozenSnapshotHash) return false
  const cases = fixture.cases || []
  if (cases.length !== 24 || cases.some((item) => !String(item?.caseId || '').trim() || !item.reference || typeof item.reference !== 'object')) return false
  const thresholds = fixture.manifest?.validationThresholds
  if (!thresholds || SPECIAL_GAS_METRIC_KEYS.some((metric) => !Number.isFinite(Number(thresholds[metric])))) return false
  const caseIds = new Set(cases.map((item) => item.caseId))
  const reviewIds = new Set((fixture.userReviews || []).map((review) => review.caseId))
  return caseIds.size === 24 && reviewIds.size === 24 && [...caseIds].every((caseId) => reviewIds.has(caseId)) && [...reviewIds].every((caseId) => caseIds.has(caseId)) && (fixture.userReviews || []).every((review) => review.status === 'human-reviewed') && !(fixture.disputes || []).some((dispute) => dispute.status !== 'resolved')
}

function notReady() {
  return { exitCode: 1, validationStatus: 'research', failures: [{ code: 'SPECIAL_GAS_VALIDATION_NOT_READY', message: '双轮盲标、冻结案例、手册哈希或用户复核尚未完整。' }] }
}

function executionFailure(caseId, cause) {
  return { exitCode: 2, validationStatus: 'research', caseMetrics: [], failures: [{ code: 'SPECIAL_GAS_CASE_EXECUTION_FAILED', caseId, message: cause?.message || String(cause) }] }
}

export async function runSpecialGasValidation(fixture = {}, { caseExecutor, seed = 20260714, iterations = 1000 } = {}) {
  if (!readiness(fixture) || typeof caseExecutor !== 'function') return notReady()
  const caseMetrics = []
  for (const item of fixture.cases) {
    try {
      const actual = await caseExecutor(item)
      caseMetrics.push({ caseId: item.caseId, ...computeSpecialGasCaseMetrics(item.reference, actual) })
    } catch (cause) {
      return executionFailure(item.caseId, cause)
    }
  }
  const aggregate = aggregateSpecialGasValidation(caseMetrics, { thresholds: fixture.manifest.validationThresholds, seed, iterations })
  return {
    exitCode: aggregate.failures.length ? 1 : 0,
    validationStatus: aggregate.failures.length ? 'research' : 'internally-validated',
    projectId: fixture.projectId,
    manifestHash: fixture.manifestHash,
    handbookHash: fixture.handbookHash,
    frozenSnapshotHash: fixture.frozenSnapshot.frozenSnapshotHash,
    thresholds: fixture.manifest.validationThresholds,
    ...aggregate,
    caseMetrics
  }
}

export function createSpecialGasValidationRunner({ repository, specialGasService, caseExecutor, jobManager = createJobManager({ concurrency: 1 }), now = () => new Date().toISOString(), randomUUID = systemRandomUUID } = {}) {
  const runs = new Map()
  async function getFixture(projectId) { return repository.getValidationFixture(projectId) }
  async function freezeProject(projectId) { const fixture = await getFixture(projectId); const frozen = freezeSpecialGasProject(fixture, { now }); await repository.saveValidationFreeze?.(projectId, frozen); return frozen }
  async function executeCase(item, actor = {}) {
    if (!specialGasService) throw new Error('特气验证缺少正式分析服务')
    const scenarioInput = {
      ...(item.scenario || {}),
      materialId: item.scenario?.materialId || item.materialId,
      equipmentTemplateId: item.scenario?.equipmentTemplateId || 'gas-cabinet-v1'
    }
    const scenario = item.scenario?.scenarioId
      ? { id: item.scenario.scenarioId }
      : await specialGasService.createScenario(scenarioInput, { userId: actor.userId || null })
    const started = await specialGasService.startAnalysis(scenario.id, { userId: actor.userId || null })
    const completed = await started.promise
    if (!completed || completed.status !== 'complete' || !completed.result) throw new Error(`案例 ${item.caseId} 正式分析未完成`)
    const evidence = specialGasService.listEvidence?.(started.runId) || []
    return { ...completed.result, evidence: { ...(completed.result.evidence || {}), provided: evidence } }
  }
  async function startRun(projectId, actor = {}) {
    const fixture = await getFixture(projectId)
    if (!fixture?.frozen) { const error = new Error('项目尚未冻结'); error.code = 'SPECIAL_GAS_VALIDATION_NOT_READY'; throw error }
    const run = repository.createAnalysisRun({ id: randomUUID(), runKind: 'validation-suite', scenarioId: null, status: 'running', modelVersion: 'special-gas-v1', inputHash: fixture.frozenSnapshotHash || fixture.manifestHash, createdBy: actor.userId || null })
    runs.set(run.id, run)
    const promise = jobManager.run(`special-gas-validation:${run.id}`, async () => {
      const result = await runSpecialGasValidation(fixture, { caseExecutor: caseExecutor || ((item) => executeCase(item, actor)) })
      const updated = { ...run, status: result.exitCode === 0 ? 'complete' : 'failed', result, resultHash: result.resultHash || null, completedAt: now() }
      runs.set(run.id, updated)
      repository.updateAnalysisRun(run.id, { status: updated.status, result, resultHash: result.resultHash || null, completedAt: updated.completedAt })
      if (Array.isArray(result.caseMetrics) && result.caseMetrics.length > 0) {
        const report = buildSpecialGasValidationReport(result, { projectId, runId: run.id, snapshotHash: fixture.frozenSnapshotHash, handbookHash: fixture.handbookHash, manifestHash: fixture.manifestHash, modelVersion: run.modelVersion })
        repository.saveReport({ ...report, projectId, runId: run.id, status: result.exitCode === 0 ? 'complete' : 'research', validationStatus: result.validationStatus, frozenSnapshotHash: fixture.frozenSnapshotHash, createdBy: actor.userId || null })
      }
      return updated
    })
    return { id: run.id, status: 'running', promise }
  }
  return { freezeProject, startRun, getRun: (id) => runs.get(id) || repository.getAnalysisRun?.(id), getLatestReport: (projectId) => repository.getLatestValidationReport?.(projectId) || null }
}
