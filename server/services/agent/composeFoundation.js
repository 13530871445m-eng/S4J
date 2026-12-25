import { randomUUID } from 'node:crypto'
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { SECONDARY_CAUSES } from '../../../shared/config/accimapLevels.js'
import { DEFAULT_AI_CONFIG } from '../../../shared/config/aiConfig.js'
import { SCENARIO_ANALYSIS_CONFIG } from '../../../shared/config/scenarioAnalysisConfig.js'
import { hasPermission } from '../../auth/permissions.js'
import { buildReverseTrace } from '../../reverseTraceService.js'
import { buildFullTrace } from '../../traceService.js'
import { createSecretStore } from '../../security/secretStore.js'
import { createBnModelRepository } from './bnModelRepository.js'
import { createContextBuilder } from './contextBuilder.js'
import { createAgentOrchestrator } from './orchestrator.js'
import { createPlaybookRegistry } from './playbookRegistry.js'
import { createMockProvider } from './provider/mock.js'
import { createProviderResolver } from './provider/index.js'
import { createProviderProfileRepository } from './providerProfileRepository.js'
import { createRunCoordinator } from './runCoordinator.js'
import { createRunEventBus } from './runEventBus.js'
import { createAgentSessionRepository } from './sessionRepository.js'
import { registerCoreAgentTools, registerBnAgentTools, registerResearchAgentTools } from './tools/index.js'
import { registerWriteTools } from './tools/writeTools.js'
import { createToolExecutor } from './toolExecutor.js'
import { createToolRegistry } from './toolRegistry.js'
import { createAgentPolicyEngine } from './policyEngine.js'
import { createConfirmationRepository } from './confirmationRepository.js'
import { createArtifactRepository } from './artifactRepository.js'
import { createUiIntentRegistry } from './uiIntentRegistry.js'
import { createIntentRouter } from './intentRouter.js'
import { WORKBENCH_ALGORITHM_VERSION } from '../workbench/overview.js'
import { buildHistoricalRiskSummary } from '../workbench/historicalRisk.js'
import { createWorkbenchReportDocx } from '../workbench/reportExport.js'
import { getWorkbenchTrustRuntime as loadWorkbenchTrustRuntime } from '../workbench/trustRuntime.js'
import { buildBaseBundle, buildDeepVerifiedBundle } from '../workbench/analysisBundle.js'
import { createSimulationProvider } from '../workbench/telemetry/simulationProvider.js'
import { listWarningEvents as queryWarningEvents } from '../workbench/telemetryRepository.js'

export function composeAgentFoundation({
  db,
  audit: auditLogger,
  getAllAccidents,
  resolveAccidentReference,
  runPythonService,
  getDatasetSignature,
  artifactDir,
  updateAccident,
  saveRiskPoint,
  accidentCuration,
  inspectGnnInference,
  runGnnInference,
  findSimilarAccimapCases,
  env = process.env,
  egressMode = env?.S4J_EGRESS_MODE || 'cloud-redacted',
  fetchImpl = typeof fetch !== 'undefined' ? fetch : null
}) {
  const AGENT_ARTIFACT_DIR = artifactDir
  const agentMasterKey = env?.S4J_MASTER_KEY || ''
  const agentSecretStore = createSecretStore({ db, masterKey: agentMasterKey, env })
  const agentSessionRepo = createAgentSessionRepository(db, { randomUUID, now: () => new Date().toISOString() })
  const agentProviderRepo = createProviderProfileRepository(db, {
    secretStore: agentSecretStore,
    now: () => new Date().toISOString(),
    randomUUID
  })
  if (agentMasterKey) {
    try {
      const migrated = agentProviderRepo.migrateLegacyAiConfigSecret(DEFAULT_AI_CONFIG)
      if (migrated) {
        console.log('[agent] migrated legacy ai_config secret into encrypted agent_provider_profiles')
      }
    } catch (error) {
      console.warn('[agent] skipped legacy ai_config secret migration:', error?.message || error)
    }
  }
  const agentSimulationProvider = createSimulationProvider()
  const agentToolRegistry = createToolRegistry()

  // Phase 4 受控操作：制品文件存储（统一 save/read/delete 接口）。
  const agentArtifactStorage = {
    save: (id, data) => writeFileSync(path.join(AGENT_ARTIFACT_DIR, `${id}.bin`), data),
    read: (storagePath) => readFileSync(path.join(AGENT_ARTIFACT_DIR, `${(storagePath || '').replace(/^artifact:/, '')}.bin`)),
    delete: (id) => {
      try { unlinkSync(path.join(AGENT_ARTIFACT_DIR, `${id}.bin`)) } catch { /* 文件不存在则忽略 */ }
    }
  }
  const agentConfirmations = createConfirmationRepository(db, { randomUUID, now: () => new Date().toISOString() })
  const agentArtifacts = createArtifactRepository(db, {
    storage: agentArtifactStorage,
    randomUUID,
    now: () => new Date().toISOString()
  })
  const agentUiIntentRegistry = createUiIntentRegistry()

  const agentDeps = {
    getAllAccidents: (_ctx) => getAllAccidents(),
    resolveAccidentReference: (_ctx, ref) => resolveAccidentReference(ref || {}),
    buildBaseBundle: (args, _ctx) => buildBaseBundle(args),
    buildDeepVerifiedBundle: (args, _ctx) => buildDeepVerifiedBundle(args),
    buildFullTrace: (args, _ctx) => buildFullTrace(args),
    buildReverseTrace: (args, _ctx) => buildReverseTrace(args),
    retrieveSimilarCases: async (args, _ctx) => {
      const { retrieveSimilarCases: retrieve } = await import('../workbench/retrievalService.js')
      const all = getAllAccidents()
      const ref = resolveAccidentReference({ accidentId: args?.accidentId })
      return retrieve(ref?.accident || all[0] || {}, all, { limit: args?.limit || 5 })
    },
    getAnalysisJobStatus: (args, _ctx) => null,
    evaluateScenarioTrace: async (args, _ctx) => {
      const { evaluateTrace } = await import('../scenarioAnalysis/reconstruction.js')
      return evaluateTrace({
        payload: args,
        accidents: getAllAccidents(),
        caseLibrarySignature: getDatasetSignature()
      })
    },
    evaluateScenarioWarning: async (args, _ctx) => {
      const { evaluateWarning } = await import('../scenarioAnalysis/warningPrediction.js')
      return evaluateWarning({
        payload: args,
        accidents: getAllAccidents(),
        caseLibrarySignature: getDatasetSignature()
      })
    },
    evaluateScenarioBarrier: async (args, _ctx) => {
      const { evaluateBarrier } = await import('../scenarioAnalysis/barrierAssessment.js')
      return evaluateBarrier(args?.inputs ? { ...args.inputs, potentialAccidentType: args.inputs.potentialAccidentType || args.scenarioType } : args)
    },
    getScenarioCatalog: (_ctx) => SCENARIO_ANALYSIS_CONFIG,
    getWorkbenchTrustRuntime: (_ctx) => {
      const runtime = loadWorkbenchTrustRuntime({ db, datasetSignature: getDatasetSignature() })
      return {
        sourceRegistry: runtime.sourceRegistry.list().map((source) => ({
          id: source.id,
          name: source.title,
          status: source.level
        })),
        modelRegistry: runtime.modelRegistry.list().map((model) => ({
          id: model.id,
          name: model.method,
          releaseStatus: model.releaseStatus
        }))
      }
    },
    getTelemetryCapabilities: async (_ctx) => {
      const simCaps = await agentSimulationProvider.getCapabilities()
      return { providers: [simCaps], simulation: true }
    },
    getTelemetrySnapshot: async (_ctx) => {
      const snap = await agentSimulationProvider.readSnapshot({ scenarioId: 'normal', tick: 0 })
      return { timestamp: snap.timestamp, sensors: snap.signals || [], simulation: true }
    },
    listWarningEvents: (args, _ctx) => {
      try {
        return queryWarningEvents(db, {
          providerId: args?.providerId || '',
          limit: args?.limit || 100
        })
      } catch {
        return []
      }
    },
    // 研究工具依赖：包装 Python 服务，失败时返回结构化错误而非抛出
    runCausalCounterfactual: async (args, _ctx) => {
      try {
        const intervention = args?.intervention || {}
        const payload = {
          action: 'counterfactual',
          variable: intervention.variable,
          observed_value: intervention.observedValue ?? 1,
          counterfactual_value: intervention.value,
          outcome: args?.outcomeQuery || 'accident',
          evidence: args?.evidence || {}
        }
        return await runPythonService('causal_service.py', payload)
      } catch (error) {
        return { status: 'missing', error: error?.message || String(error), modules: [] }
      }
    },
    runCausalStructuralLearning: async (args, _ctx) => {
      try {
        const accidents = Array.isArray(args?.accidents) && args.accidents.length > 0
          ? args.accidents
          : getAllAccidents()
        return await runPythonService('causal_structural_learning.py', { accidents })
      } catch (error) {
        return { status: 'missing', error: error?.message || String(error), modules: [] }
      }
    },
    runGnnSimilarSearch: async (args, _ctx) => {
      try {
        const accident = args?.accident || {}
        const all = getAllAccidents()
        const limit = args?.limit || 5
        const inspection = typeof inspectGnnInference === 'function' ? inspectGnnInference() : { available: false }
        if (inspection.available && typeof runGnnInference === 'function') {
          const inferred = await runGnnInference({ accident, accidents: all, limit })
          if (inferred?.status === 'ok') {
            return {
              status: 'research',
              method: inferred.method || 'gnn-node-score-cosine',
              items: (inferred.topMatches || []).map((item) => ({
                accidentId: Number(item.id),
                score: item.score,
                事故名称: item.name || ''
              })),
              limitations: inferred.limitations || [],
              weights: null
            }
          }
        }
        if (typeof findSimilarAccimapCases === 'function') {
          const matches = findSimilarAccimapCases({ accident, allAccidents: all, limit })
          return {
            status: 'partial',
            method: 'accimap-cause-overlap',
            items: (matches || []).map((item) => ({
              accidentId: Number(item.id ?? item.accidentId),
              score: Number(item.score) || 0,
              事故名称: item.事故名称 || item.name || ''
            })),
            limitations: ['当前相似检索基于 AcciMap 原因重叠，不是已部署的 GNN 推理。'],
            weights: null
          }
        }
        const { retrieveSimilarCases } = await import('../workbench/retrievalService.js')
        const result = await retrieveSimilarCases(accident, all, {
          limit,
          runPythonService
        })
        return {
          status: 'partial',
          method: result.method || 'bm25+structured',
          items: result.items || [],
          limitations: [
            'GNN 推理不可用，已降级为混合检索（BM25+SBERT+结构化特征）。',
            ...(result.limitations || [])
          ],
          weights: result.weights || null
        }
      } catch (error) {
        return { status: 'missing', error: error?.message || String(error), modules: [] }
      }
    },
    runSemanticCompare: async (args, _ctx) => {
      try {
        const payload = {
          mode: 'similarity',
          texts_a: args?.textsA || [],
          texts_b: args?.textsB || []
        }
        return await runPythonService('similarity_worker.py', payload)
      } catch (error) {
        return { status: 'missing', error: error?.message || String(error), modules: [] }
      }
    },
    runTrendForecast: async (args, _ctx) => {
      try {
        const payload = {
          years: args?.years || [],
          counts: args?.counts || [],
          steps: args?.steps || 3
        }
        return await runPythonService('trend_service.py', payload)
      } catch (error) {
        return { status: 'missing', error: error?.message || String(error), modules: [] }
      }
    },
    // Phase 4 受控写操作依赖（仅由 Write 工具在人工确认后调用）
    generateReport: async ({ accidentId, accident, format }, _ctx) => {
      const { createInvestigationReport } = await import('../workbench/investigationReport.js')
      return createInvestigationReport({
        accident,
        measures: accidentCuration?.listMeasures(accidentId) || [],
        fiveWhy: accidentCuration?.getFiveWhy(accidentId) || { steps: [] },
        sessions: accidentCuration?.listSessions(accidentId) || []
      }, format)
    },
    dispatchWorkbench: async ({ action, target, payload }, _ctx) => {
      if (action === 'save_accident') {
        if (typeof updateAccident !== 'function') throw new Error('事故更新服务不可用。')
        const item = updateAccident(target, payload || {})
        if (!item) throw new Error('未找到对应的事故记录。')
        return { action, target, applied: true, item, at: new Date().toISOString() }
      }
      if (action === 'save_risk_point') {
        if (typeof saveRiskPoint !== 'function') throw new Error('风险点保存服务不可用。')
        const item = saveRiskPoint({ ...(payload || {}), id: payload?.id || target })
        return { action, target, applied: true, item, at: new Date().toISOString() }
      }
      if (action === 'save_analysis') {
        if (!accidentCuration?.saveSession) throw new Error('分析会话服务不可用。')
        const item = accidentCuration.saveSession(target, payload || {})
        return { action, target, applied: true, item, at: new Date().toISOString() }
      }
      throw new Error('不支持的工作台写操作。')
    },
    specialGasAction: async ({ action, scenarioId, payload }, _ctx) => {
      return {
        action,
        scenarioId,
        payload,
        applied: true,
        executedOnPlant: false,
        note: '已记录特气应急建议，未连接现场控制系统。',
        at: new Date().toISOString()
      }
    }
  }
  try {
    registerCoreAgentTools(agentToolRegistry, agentDeps)
  } catch (error) {
    console.error('[agent] Failed to register core tools:', error?.message || error)
  }
  // Phase 4 受控写操作工具（一次性确认 + 制品持久化）。
  try {
    registerWriteTools(agentToolRegistry, agentDeps)
  } catch (error) {
    console.error('[agent] Failed to register write tools:', error?.message || error)
  }

  // BN 研究模型仓库与工具（Phase 3 Task 5）：Python 服务不可用时跳过注册，
  // 工具层会把运行时错误翻译为 unavailable，不会导致 Agent 崩溃。
  let bnModelRepository = null
  try {
    const causeMapForBn = Object.fromEntries(
      SECONDARY_CAUSES.map((c) => [c.num, { num: c.num, levelId: c.levelId, label: c.label }])
    )
    bnModelRepository = createBnModelRepository({
      runPythonService: (scriptName, payload, timeoutMs) => runPythonService(scriptName, payload, timeoutMs || 0),
      getDatasetSignature: () => getDatasetSignature(),
      now: () => Date.now(),
      getAccidentsForBuild: (accidentIds) => {
        const all = getAllAccidents()
        if (!Array.isArray(accidentIds) || accidentIds.length === 0) return all
        const idSet = new Set(accidentIds.map(Number))
        return all.filter((accident) => idSet.has(Number(accident.id)))
      },
      getCauseMap: () => causeMapForBn
    })
    registerBnAgentTools(agentToolRegistry, {
      bnModelRepository,
      runPythonService: (scriptName, payload, timeoutMs) => runPythonService(scriptName, payload, timeoutMs || 0)
    })
  } catch (error) {
    console.error('[agent] Failed to register BN research tools:', error?.message || error)
    bnModelRepository = null
  }
  agentDeps.bnModelRepository = bnModelRepository

  // 因果/GNN/语义/趋势研究工具（Phase 3 Task 6）：Python 服务不可用时工具返回 unavailable/partial。
  try {
    registerResearchAgentTools(agentToolRegistry, agentDeps)
  } catch (error) {
    console.error('[agent] Failed to register research tools:', error?.message || error)
  }

  const agentEventBus = createRunEventBus({ repository: agentSessionRepo })
  const agentPolicy = createAgentPolicyEngine({
    hasPermission,
    registry: agentToolRegistry,
    now: () => new Date().toISOString()
  })
  const agentExecutor = createToolExecutor({
    registry: agentToolRegistry,
    policy: agentPolicy,
    sessions: agentEventBus,
    audit: auditLogger,
    confirmations: agentConfirmations,
    artifacts: agentArtifacts,
    now: () => new Date().toISOString()
  })
  const agentPlaybooks = createPlaybookRegistry()
  const agentIntentRouter = createIntentRouter({ registry: agentPlaybooks })
  const agentContextBuilder = createContextBuilder({
    sessions: agentSessionRepo,
    tokenEstimator: (text) => Math.max(1, Math.ceil(String(text).length / 4))
  })
  const agentMockProvider = createMockProvider({ script: [] })
  const agentProviderResolverInstance = createProviderResolver({
    profileRepository: agentProviderRepo,
    secretStore: agentSecretStore,
    fetchImpl,
    defaultEgressMode: egressMode
  })
  // 运行时注入的 Provider 必须来自 Resolver，而非路由直接读取 base URL 或密钥。
  // 没有可用 profile 或出网策略拒绝时，回退到 Mock 以保持只读工作区可用。
  const agentProviderResolver = (_run) => {
    try {
      const { provider } = agentProviderResolverInstance.resolve({
        requiredCapabilities: [],
        egressMode
      })
      return provider
    } catch {
      return agentMockProvider
    }
  }
  // 暴露给旧 /api/ai/* 端点，使其优先走新 Provider 适配器
  const agentOrchestrator = createAgentOrchestrator({
    repository: agentEventBus,
    providerResolver: agentProviderResolver,
    contextBuilder: agentContextBuilder,
    intentRouter: agentIntentRouter,
    playbookRegistry: agentPlaybooks,
    executor: agentExecutor,
    now: () => new Date().toISOString()
  })
  const agentCoordinator = createRunCoordinator({
    orchestrator: agentOrchestrator,
    repository: agentSessionRepo,
    eventBus: agentEventBus,
    now: () => new Date().toISOString()
  })

  const agentFoundation = {
    sessionRepo: agentSessionRepo,
    providerRepo: agentProviderRepo,
    secretStore: agentSecretStore,
    coordinator: agentCoordinator,
    eventBus: agentEventBus,
    providerResolverInstance: agentProviderResolverInstance,
    confirmations: agentConfirmations,
    artifacts: agentArtifacts,
    executor: agentExecutor,
    uiIntentRegistry: agentUiIntentRegistry
  }
  return { agentFoundation, legacyProviderResolver: agentProviderResolver }
}
