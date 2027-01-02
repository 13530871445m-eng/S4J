import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

import {
  buildSensorEvidenceFromPayload,
  computeAccimapBnInference,
  computeAccimapBnIntervention,
  findSimilarAccimapCases,
  summarizeAccimapValidation
} from '../shared/services/accimapInference.js'
import { normalizeText } from '../shared/utils/dataFormat.js'
import { buildReverseTrace } from './reverseTraceService.js'
import { buildForwardPredict } from './forwardPredictService.js'
import { buildFullTrace, clearTraceCache } from './traceService.js'
import { initializeAuthSchema } from './auth/schema.js'
import { initializeValidationSchema } from './validation/schema.js'
import { createValidationService } from './validation/service.js'
import { freezeValidationDataset } from './validation/freeze.js'
import { createValidationRuntime } from './validation/runtime.js'
import { createUserRepository } from './auth/userRepository.js'
import { createSessionService } from './auth/session.js'
import { createAuditLogger } from './auth/audit.js'
import { createRequestSecurity } from './middleware/requestSecurity.js'
import { loadServerConfig } from './app/config.js'
import { assertSafeDatabasePath } from './security/dataPaths.js'
import { ensureLocalModeAdmin } from './auth/localMode.js'
import { loginRateLimiter, recoveryRateLimiter, analysisRateLimiter } from './middleware/rateLimit.js'
import { createPythonServices } from './runtime/pythonServices.js'
import { createWorkspaceRepository } from './repositories/workspaceRepository.js'
import { createGnnRuntime } from './services/gnn/runtime.js'
import { createAiResponses } from './services/ai/responses.js'
import { createAnalysisWarmup } from './services/analysisWarmup.js'
import { composeAgentFoundation } from './services/agent/composeFoundation.js'
import { initializeAgentSchema } from './services/agent/schema.js'
import { initializeTelemetrySchema } from './services/workbench/telemetryRepository.js'
import { seedBundledWorkspaceAccidentsIfNeeded } from './workspaceBootstrap.js'
import {
  buildSnapshotStatus,
  exportRuntimeAccidentsToSnapshot
} from './services/workbench/accidentSnapshotExport.js'
import { buildApiRouter } from './routes/index.js'
import { createScenarioLru } from './routes/scenarioAnalysis.js'
import { SCENARIO_ANALYSIS_CONFIG } from '../shared/config/scenarioAnalysisConfig.js'
import { DEFAULT_LEC_CONFIG } from '../shared/config/lecConfig.js'
import { DEFAULT_AI_CONFIG } from '../shared/config/aiConfig.js'
import { corsHeaders, sendJson as sendJsonHttp, sendNoContent as sendNoContentHttp, readJsonBody as readJsonBodyHttp } from './httpUtils.js'
import { createStaticAssetHandler, isApiPath } from './app/staticAssets.js'
import { bootstrapMasterKey } from './security/masterKeyBootstrap.js'
import { createWorkbenchCache } from './services/workbench/cache.js'
import { configureEmbeddingCache } from './services/workbench/embeddingCache.js'
import { WORKBENCH_ALGORITHM_VERSION } from './services/workbench/overview.js'
import { createJobManager } from './services/workbench/jobManager.js'
import { buildBaseBundle, buildDeepVerifiedBundle } from './services/workbench/analysisBundle.js'
import { createWorkbenchReportDocx } from './services/workbench/reportExport.js'
import { initializeSpecialGasSchema } from './domains/specialGas/schema.js'
import { createSpecialGasRepository } from './domains/specialGas/repository.js'
import { createSpecialGasCatalogRegistry } from './domains/specialGas/catalogRegistry.js'
import { createSpecialGasService } from './domains/specialGas/application/service.js'
import { initializeSpecialGasValidationSchema } from './domains/specialGas/validation/schema.js'
import { initializeSpecialGasReportsSchema } from './domains/specialGas/reports/schema.js'
import { initializeSpecialGasBridgeSchema } from './domains/specialGas/bridgeSchema.js'
import { initializeReviewArchiveSchema } from './domains/specialGas/reviewArchiveSchema.js'
import { createReviewArchiveStore } from './services/workbench/reviewArchiveStore.js'
import { createSpecialGasCopilotService } from './domains/specialGas/copilotService.js'
import { resolveGoldCaseLabelsPath } from './services/workbench/goldCaseReview.js'
import { resolveSourceBackedDraftsPath } from './services/workbench/sourceBackedReview.js'
import { initializeAccidentCurationSchema } from './services/workbench/accidentCurationSchema.js'
import { createSpecialGasBridgeService } from './domains/specialGas/application/bridgeService.js'
import { createAccidentCurationRepository } from './services/workbench/accidentCurationRepository.js'
import { createInvestigationReport, createInvestigationReportDocx, createInvestigationReportPdf } from './services/workbench/investigationReport.js'
import { createSpecialGasReviewService } from './domains/specialGas/validation/reviewService.js'
import { createSpecialGasValidationRunner } from './domains/specialGas/validation/runValidation.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const PYTHON_SCRIPT_REQUIREMENTS = {
  'bn_service.py': ['pgmpy', 'numpy', 'pandas'],
  'causal_service.py': ['pgmpy'],
  // causal_structural_learning.py 优雅降级: 缺失 pandas/causallearn 时返回专家先验 DAG
  'causal_structural_learning.py': [],
  'report_extract_service.py': ['pypdf', 'pdfplumber'],
  // Keep similarity runtime probe lightweight and let the ONNX worker self-check
  // onnxruntime/tokenizers and the local BGE model directory on launch.
  'similarity_service.py': [],
  'trend_service.py': ['statsmodels', 'pandas']
}

const ANALYSIS_CACHE_TYPES = {
  traceFull: 'trace_full',
  reverseTrace: 'reverse_trace',
  forwardPredict: 'forward_predict'
}

export const SQLITE_BUSY_TIMEOUT_MS = 5000

function sendJson(res, statusCode, payload) {
  sendJsonHttp(res, statusCode, payload)
}

function attachmentContentType(filename) {
  const lower = String(filename || '').toLowerCase()
  if (lower.endsWith('.pdf')) return 'application/pdf'
  if (lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  return 'application/octet-stream'
}

function sendAttachment(res, filename, buffer) {
  const safeName = String(filename || 'download.bin')
  res.writeHead(200, {
    'Content-Type': attachmentContentType(safeName),
    'Content-Disposition': `attachment; filename="${safeName.replace(/[^\x20-\x7E]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
    'Cache-Control': 'private, no-cache',
    ...corsHeaders()
  })
  res.end(buffer)
}

function sendNoContent(res) {
  sendNoContentHttp(res)
}

function readJsonBody(req) {
  return readJsonBodyHttp(req)
}

function readJsonFile(filePath, fallback = null) {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8'))
  } catch {
    return fallback
  }
}

function writeJsonFile(filePath, payload) {
  writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8')
}

function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`
  }
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

function hashText(value) {
  return createHash('sha1').update(String(value ?? '')).digest('hex')
}

function normalizeAccimapCauseList(value) {
  return [...new Set(
    (Array.isArray(value) ? value : [])
      .map((item) => Number(item))
      .filter((item) => Number.isFinite(item))
  )].sort((a, b) => a - b)
}

function normalizeScenarioInput(input = {}) {
  return {
    accidentName: normalizeText(input.事故名称 || input.accidentName || ''),
    accidentType: normalizeText(input.事故类型 || input.accidentType || ''),
    processEquip: normalizeText(input.工艺设备 || input.processEquip || ''),
    processOperation: normalizeText(input.工艺操作 || input.processOperation || ''),
    unitOperation: normalizeText(input.单元操作 || input.unitOperation || ''),
    operationStage: normalizeText(input.运营阶段 || input.operationStage || ''),
    chemProcess: normalizeText(input.化工工艺 || input.chemProcess || ''),
    accidentLevel: normalizeText(input.事故等级 || input.accidentLevel || ''),
    industry: normalizeText(input.行业 || input.industry || ''),
    directCause: normalizeText(input.直接原因 || input.directCause || ''),
    indirectCause: normalizeText(input.间接原因 || input.indirectCause || ''),
    economicLoss: normalizeText(input.经济损失 || input.economicLoss || ''),
    deaths: Number.isFinite(Number(input.死亡人数 ?? input.deaths)) ? Number(input.死亡人数 ?? input.deaths) : 0,
    injuries: Number.isFinite(Number(input.受伤人数 ?? input.injuries)) ? Number(input.受伤人数 ?? input.injuries) : 0,
    accimapCauses: normalizeAccimapCauseList(input.accimapCauses)
  }
}

function buildScenarioInputFromBody(body = {}) {
  return normalizeScenarioInput({
    事故名称: body.事故名称 || body.accidentName || '',
    事故类型: body.事故类型 || body.accidentType || '',
    工艺设备: body.工艺设备 || body.processEquip || '',
    工艺操作: body.工艺操作 || body.processOperation || '',
    单元操作: body.单元操作 || body.unitOperation || '',
    运营阶段: body.运营阶段 || body.operationStage || '',
    化工工艺: body.化工工艺 || body.chemProcess || '',
    事故等级: body.事故等级 || body.accidentLevel || '',
    行业: body.行业 || body.industry || '',
    直接原因: body.直接原因 || body.directCause || '',
    间接原因: body.间接原因 || body.indirectCause || '',
    经济损失: body.经济损失 || body.economicLoss || '',
    死亡人数: body.死亡人数 || body.deaths || 0,
    受伤人数: body.受伤人数 || body.injuries || 0,
    accimapCauses: body.accimapCauses
  })
}

function buildTraceFullCacheKey(accidentId, fields = []) {
  const normalizedFields = [...new Set((Array.isArray(fields) ? fields : []).map((item) => String(item).trim()).filter(Boolean))].sort()
  return `${ANALYSIS_CACHE_TYPES.traceFull}:${accidentId}:${normalizedFields.join(',') || 'all'}`
}

function buildScenarioCacheKey(cacheType, input) {
  return `${cacheType}:${hashText(stableStringify(normalizeScenarioInput(input)))}`
}

export function initializeWorkspaceTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accidents (
      external_id TEXT PRIMARY KEY,
      source_name TEXT,
      payload TEXT NOT NULL,
      imported_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS risk_points (
      id TEXT PRIMARY KEY,
      name TEXT,
      risk_score REAL,
      payload TEXT NOT NULL,
      created_at TEXT,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS lec_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      request_payload TEXT NOT NULL,
      response_payload TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_config (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS analysis_cache (
      cache_key TEXT PRIMARY KEY,
      cache_type TEXT NOT NULL,
      dataset_signature TEXT NOT NULL,
      accident_id TEXT,
      payload_json TEXT NOT NULL,
      result_json TEXT NOT NULL,
      status TEXT NOT NULL,
      elapsed_ms INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_analysis_cache_type_dataset
      ON analysis_cache (cache_type, dataset_signature);

    CREATE INDEX IF NOT EXISTS idx_analysis_cache_accident
      ON analysis_cache (accident_id);
  `)

  if (!db.prepare('SELECT payload FROM lec_config WHERE id = 1').get()) {
    db.prepare('INSERT INTO lec_config (id, payload, updated_at) VALUES (1, ?, ?)')
      .run(JSON.stringify(DEFAULT_LEC_CONFIG), new Date().toISOString())
  }

  if (!db.prepare('SELECT payload FROM ai_config WHERE id = 1').get()) {
    db.prepare('INSERT INTO ai_config (id, payload, updated_at) VALUES (1, ?, ?)')
      .run(JSON.stringify(DEFAULT_AI_CONFIG), new Date().toISOString())
  }
}

function ensureDirectory(dirPath) {
  if (!existsSync(dirPath)) {
    mkdirSync(dirPath, { recursive: true })
  }
}

export function createRuntime(config = {}) {
  const env = config.env || process.env
  const baseConfig = loadServerConfig(env)
  const effectiveConfig = { ...baseConfig, ...config }

  const DATA_DIR = effectiveConfig.dataDir || path.join(__dirname, 'data')
  const WORKSPACE_ACCIDENTS_PATH = effectiveConfig.workspaceSnapshotPath || path.join(__dirname, 'workspace', 'accidents.json')
  const GNN_RUNS_DIR = effectiveConfig.gnnRunsDir || path.join(DATA_DIR, 'gnn-runs')
  const AGENT_ARTIFACT_DIR = effectiveConfig.agentArtifactDir || path.join(DATA_DIR, 'agent-artifacts')
  const PYTHON_CACHE_DIR = effectiveConfig.pythonCacheDir || path.join(DATA_DIR, 'python-cache')
  configureEmbeddingCache({ cacheDir: PYTHON_CACHE_DIR })
  const HUGGINGFACE_CACHE_DIR = effectiveConfig.huggingfaceCacheDir || path.join(PYTHON_CACHE_DIR, 'huggingface')
  const VALIDATION_SNAPSHOT_ROOT = effectiveConfig.validationSnapshotRoot || path.join(__dirname, 'validation', 'snapshots')
  const VALIDATION_WORK_ROOT = effectiveConfig.validationWorkRoot || path.join(__dirname, 'validation', 'work')
  const VALIDATION_REPORT_ROOT = effectiveConfig.validationReportRoot || path.join(__dirname, 'validation', 'reports')
  const DB_PATH = effectiveConfig.databasePath
    ? assertSafeDatabasePath(path.resolve(effectiveConfig.databasePath))
    : baseConfig.databasePath
  const DEFAULT_ANALYSIS_PREWARM_LIMIT = Math.max(0, Number(effectiveConfig.analysisPrewarmLimit ?? 50))
  const DEFAULT_GNN_SOURCE_DIR = effectiveConfig.gnnSourceDir || path.join(__dirname, '..', 'accimap_gnn')

  const BUNDLED_RUNTIME_PYTHON_CANDIDATES = [
    env.S4J_BUNDLED_PYTHON,
    path.join(__dirname, '..', '_runtime', 'python', 'python.exe'),
    path.join(__dirname, '..', '_runtime', 'python', 'Scripts', 'python.exe'),
    path.join(__dirname, '..', '_runtime', 'python', 'bin', 'python')
  ].filter(Boolean)

  const DEFAULT_PYTHON_CANDIDATES = [
    env.S4J_PYTHON_PATH,
    ...(effectiveConfig.releaseMode ? BUNDLED_RUNTIME_PYTHON_CANDIDATES : []),
    path.join(__dirname, '..', '.venv_runtime', 'Scripts', 'python.exe'),
    path.join(__dirname, '..', '.venv_runtime', 'bin', 'python'),
    ...(!effectiveConfig.releaseMode ? BUNDLED_RUNTIME_PYTHON_CANDIDATES : []),
    path.join(__dirname, '..', '.venv', 'Scripts', 'python.exe'),
    path.join(__dirname, '..', '.venv', 'bin', 'python'),
    'python'
  ].filter(Boolean)

  if (!env.S4J_PYTHON_PATH) {
    const bundledPython = DEFAULT_PYTHON_CANDIDATES.find((candidate) =>
      candidate && candidate !== 'python' && existsSync(candidate)
    )
    if (bundledPython && env === process.env) {
      process.env.S4J_PYTHON_PATH = bundledPython
    }
  }

  ensureDirectory(DATA_DIR)
  const masterKeyBootstrap = bootstrapMasterKey({ dataDir: DATA_DIR, env })
  const runtimeEnv = masterKeyBootstrap.masterKey
    ? { ...env, S4J_MASTER_KEY: masterKeyBootstrap.masterKey }
    : env
  ensureDirectory(path.dirname(DB_PATH))
  ensureDirectory(GNN_RUNS_DIR)
  ensureDirectory(AGENT_ARTIFACT_DIR)
  ensureDirectory(PYTHON_CACHE_DIR)
  ensureDirectory(HUGGINGFACE_CACHE_DIR)

  const ownsDb = !effectiveConfig.db
  const db = effectiveConfig.db || new DatabaseSync(DB_PATH)
  db.prepare('PRAGMA journal_mode = WAL').get()
  db.exec(`PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS}`)

  let datasetSignatureMetaKey = ''
  let datasetSignatureValue = ''

  initializeWorkspaceTables(db)
  initializeAuthSchema(db)
  initializeValidationSchema(db)
  initializeAgentSchema(db)
  initializeTelemetrySchema(db)
  initializeSpecialGasSchema(db)
  initializeSpecialGasValidationSchema(db)
  initializeSpecialGasReportsSchema(db)
  initializeAccidentCurationSchema(db)
  initializeSpecialGasBridgeSchema(db)
  initializeReviewArchiveSchema(db)
  const reviewArchiveStore = createReviewArchiveStore(db)
  reviewArchiveStore.migrateFromJson({
    goldLabelsPath: resolveGoldCaseLabelsPath(),
    sourceDraftsPath: resolveSourceBackedDraftsPath()
  })
  const specialGasCopilotService = createSpecialGasCopilotService()

  const accidentCuration = createAccidentCurationRepository(db)
  const workbenchModelsPath = path.join(__dirname, 'data', 'workbenchModels.json')
  const validationRuntime = createValidationRuntime(db, {
    snapshotRoot: VALIDATION_SNAPSHOT_ROOT,
    workRoot: VALIDATION_WORK_ROOT,
    reportRoot: VALIDATION_REPORT_ROOT,
    modelRecords: JSON.parse(readFileSync(workbenchModelsPath, 'utf8'))
  })
  const validationService = createValidationService(db, {
    freezeProject: (projectId) => freezeValidationDataset(
      db,
      projectId,
      path.join(VALIDATION_SNAPSHOT_ROOT, projectId)
    ),
    runProject: validationRuntime.runProject,
    releaseReport: validationRuntime.releaseReport
  })
  const userRepository = createUserRepository(db)
  const sessionService = createSessionService(db)
  const auditLogger = createAuditLogger(db)
  const localModeState = { user: null, token: '', cookie: '' }
  const localModeEnabled = Boolean(effectiveConfig.localMode)
  const localModeReady = localModeEnabled
    ? ensureLocalModeAdmin({ users: userRepository, db }).then((user) => {
      localModeState.user = user
      console.log('[local-mode] bound to 127.0.0.1; browser session signs in as local-admin')
      return user
    })
    : Promise.resolve(null)

  const requestSecurity = createRequestSecurity({
    sessionService,
    sendJson,
    audit: auditLogger,
    localMode: localModeEnabled ? localModeState : null
  })

  if (effectiveConfig.skipBootstrapSeed !== true) {
    const workspaceBootstrap = seedBundledWorkspaceAccidentsIfNeeded({
      db,
      workspacePath: WORKSPACE_ACCIDENTS_PATH
    })
    if (workspaceBootstrap.seeded) {
      console.log(`[workspace-bootstrap] seeded ${workspaceBootstrap.count} accidents from ${WORKSPACE_ACCIDENTS_PATH}`)
    }
  }

  function invalidateAnalysisState() {
    datasetSignatureMetaKey = ''
    datasetSignatureValue = ''
    clearTraceCache()
  }

  function getDatasetSignature() {
    const meta = db.prepare(`
      SELECT COUNT(*) AS count, COALESCE(MAX(imported_at), '') AS maxImportedAt
      FROM accidents
    `).get()
    const metaKey = `${meta.count}:${meta.maxImportedAt}`
    if (metaKey === datasetSignatureMetaKey && datasetSignatureValue) {
      return datasetSignatureValue
    }

    const rows = db.prepare(`
      SELECT external_id, source_name, imported_at
      FROM accidents
      ORDER BY external_id ASC
    `).all()
    datasetSignatureMetaKey = metaKey
    datasetSignatureValue = `${meta.count}:${hashText(JSON.stringify(rows))}`
    return datasetSignatureValue
  }

  const {
    getCachedAnalysis,
    saveAnalysisCache,
    clearAnalysisCache,
    getAllAccidents,
    getAccidentById,
    updateAccident,
    deleteAccident,
    resolveAccidentReference,
    getAllRiskPoints,
    getLecConfig,
    getAiConfig,
    saveAiConfig,
    saveAccidents,
    saveRiskPoint,
    deleteRiskPoint,
    clearWorkspaceData,
    logAiRun
  } = createWorkspaceRepository({
    db,
    hashText,
    stableStringify,
    invalidateAnalysisState
  })

  const {
    runPythonService,
    runPythonJson,
    getPythonExecutable,
    hasPythonRuntimeForScript,
    pythonServiceRegistry,
    getPythonSidecarStatus,
    shutdownPythonServices
  } = createPythonServices({
    serverDir: __dirname,
    huggingfaceCacheDir: HUGGINGFACE_CACHE_DIR,
    candidates: DEFAULT_PYTHON_CANDIDATES,
    scriptRequirements: PYTHON_SCRIPT_REQUIREMENTS
  })

  const scenarioAnalysisCache = createScenarioLru({
    maxEntries: SCENARIO_ANALYSIS_CONFIG.cacheMaxEntries,
    ttlMs: SCENARIO_ANALYSIS_CONFIG.cacheTtlMs
  })

  const workbenchCache = createWorkbenchCache({ db })
  const workbenchBaseJobs = createJobManager({ concurrency: 2 })
  const workbenchDeepJobs = createJobManager({ concurrency: 1 })

  const specialGasCatalogRegistry = createSpecialGasCatalogRegistry()
  const specialGasRepository = createSpecialGasRepository(db)
  const specialGasService = createSpecialGasService({
    repository: specialGasRepository,
    catalogRegistry: specialGasCatalogRegistry,
    pythonRegistry: pythonServiceRegistry,
    jobManager: createJobManager({ concurrency: 1 })
  })
  const specialGasBridgeService = createSpecialGasBridgeService({
    repository: specialGasRepository,
    accidentCuration,
    saveRiskPoint,
    getAllAccidents
  })
  const specialGasReviewService = createSpecialGasReviewService({ db })
  const specialGasValidationRunner = createSpecialGasValidationRunner({ repository: specialGasRepository, specialGasService })

  const API_CAPABILITIES = [
    'accidents',
    'risk-points',
    'lec-config',
    'bn-infer',
    'bn-intervene',
    'bn-mpe',
    'sensor-refresh',
    'gnn-similar',
    'validation-summary',
    'ai-config',
    'ai-llm',
    'report-import',
    'workbench-overview',
    'workbench-accidents',
    'workbench-analysis',
    'workbench-report-docx',
    'trace-reverse',
    'predict-forward',
    'semantic-similarity',
    'trend-forecast',
    'causal-counterfactual',
    'deps-check',
    'special-gas'
  ]
  if (effectiveConfig.enableGnnResearch) {
    API_CAPABILITIES.push('gnn-export', 'gnn-train')
  }

  const gnnRuntime = createGnnRuntime({
    getAllAccidents,
    getPythonExecutable,
    runPythonJson,
    gnnRunsDir: GNN_RUNS_DIR,
    serverDir: __dirname,
    huggingfaceCacheDir: HUGGINGFACE_CACHE_DIR,
    defaultSourceDir: DEFAULT_GNN_SOURCE_DIR,
    writeJsonFile,
    readJsonFile,
    enableResearch: effectiveConfig.enableGnnResearch,
    env
  })
  const {
    calculateSeverityScore,
    normalizeCauseRecords,
    buildGnnExportPayload,
    startGnnTraining,
    listGnnRuns,
    readRunStatus,
    checkGnnDependencies,
    inspectGnnInference,
    runGnnInference
  } = gnnRuntime

  let legacyProviderResolver = null
  const {
    createTraceAiResponse,
    createPredictAiResponse,
    createSolutionAiResponse,
    createReportImportResponse
  } = createAiResponses({
    getAllAccidents,
    getAllRiskPoints,
    getAiConfig,
    normalizeCauseRecords,
    runPythonService,
    getLegacyProviderResolver: () => legacyProviderResolver,
    egressMode: effectiveConfig.egressMode,
    fetchImpl: effectiveConfig.fetchImpl
  })

  const analysisWarmup = createAnalysisWarmup({
    defaultLimit: DEFAULT_ANALYSIS_PREWARM_LIMIT,
    getAllAccidents,
    calculateSeverityScore,
    getDatasetSignature,
    algorithmVersion: WORKBENCH_ALGORITHM_VERSION,
    buildBaseBundle,
    cache: workbenchCache
  })
  const { scheduleAnalysisWarmup } = analysisWarmup

  const AGENT_ENABLED = effectiveConfig.agentEnabled !== false
  let agentFoundation = null
  if (AGENT_ENABLED) {
    const composed = composeAgentFoundation({
      db,
      audit: auditLogger,
      getAllAccidents,
      resolveAccidentReference,
      runPythonService,
      getDatasetSignature,
      artifactDir: AGENT_ARTIFACT_DIR,
      updateAccident,
      saveRiskPoint,
      accidentCuration,
      inspectGnnInference,
      runGnnInference,
      findSimilarAccimapCases,
      env: runtimeEnv,
      egressMode: effectiveConfig.egressMode,
      fetchImpl: effectiveConfig.fetchImpl
    })
    agentFoundation = composed.agentFoundation
    legacyProviderResolver = composed.legacyProviderResolver
    API_CAPABILITIES.push('agent')
  }

const apiRouter = buildApiRouter({
  db,
  users: userRepository,
  sessions: sessionService,
  audit: auditLogger,
  service: validationService,
  getAllAccidents,
  getAccidentById,
  updateAccident,
  deleteAccident,
  accidentCuration,
  createInvestigationReport,
  createInvestigationReportDocx,
  createInvestigationReportPdf,
  getAllRiskPoints,
  getDatasetSignature,
  getCaseLibrarySignature: getDatasetSignature,
  sendJson,
  sendAttachment,
  sendNoContent,
  readJsonBody,
  scheduleAnalysisWarmup,
  saveAccidents,
  getAccidentSnapshotStatus: () => buildSnapshotStatus({
    accidents: getAllAccidents(),
    snapshotPath: WORKSPACE_ACCIDENTS_PATH
  }),
  exportAccidentSnapshot: ({ confirm } = {}) => exportRuntimeAccidentsToSnapshot({
    accidents: getAllAccidents(),
    targetPath: WORKSPACE_ACCIDENTS_PATH,
    sourceName: 'runtime-export',
    confirm
  }),
  clearWorkspaceData,
  saveRiskPoint,
  deleteRiskPoint,
  resolveAccidentReference,
  computeAccimapBnInference,
  computeAccimapBnIntervention,
  buildSensorEvidenceFromPayload,
  findSimilarAccimapCases,
  summarizeAccimapValidation,
  buildGnnExportPayload,
  startGnnTraining,
  listGnnRuns,
  readRunStatus,
  getPythonExecutable,
  checkGnnDependencies,
  inspectGnnInference,
  runGnnInference,
  isGnnResearchEnabled: () => Boolean(effectiveConfig.enableGnnResearch),
  DEFAULT_GNN_SOURCE_DIR,
  getLecConfig,
  getAiConfig,
  saveAiConfig,
  DEFAULT_LEC_CONFIG,
  createTraceAiResponse,
  createPredictAiResponse,
  createSolutionAiResponse,
  logAiRun,
  runPythonService,
  runPythonJson,
  createReportImportResponse,
  buildTraceFullCacheKey,
  getCachedAnalysis,
  saveAnalysisCache,
  buildFullTrace,
  clearTraceCache,
  clearAnalysisCache,
  buildReverseTrace,
  buildScenarioInputFromBody,
  buildScenarioCacheKey,
  buildForwardPredict,
  hasPythonRuntimeForScript,
  analysisCacheTypes: ANALYSIS_CACHE_TYPES,
  databasePath: DB_PATH,
  capabilities: API_CAPABILITIES,
  getPythonSidecarStatus,
  scenarioCache: scenarioAnalysisCache,
  cache: workbenchCache,
  algorithmVersion: WORKBENCH_ALGORITHM_VERSION,
  baseJobs: workbenchBaseJobs,
  deepJobs: workbenchDeepJobs,
  buildBaseBundle,
  buildDeepVerifiedBundle,
  createWorkbenchReportDocx,
  specialGasService,
  specialGasBridgeService,
  specialGasReviewService,
  specialGasValidationRunner,
  specialGasCopilotService,
  reviewArchiveStore,
  goldCaseLabelsPath: resolveGoldCaseLabelsPath(),
  sourceBackedDraftsPath: resolveSourceBackedDraftsPath(),
  loginRateLimiter,
  recoveryRateLimiter,
  analysisRateLimiter,
  enableLegacyIndustrialAdapters: Boolean(effectiveConfig.enableLegacyIndustrialAdapters),
  env,
  agent: agentFoundation
})

  const serveStaticAsset = effectiveConfig.serveStatic
    ? createStaticAssetHandler({
      distDir: effectiveConfig.distDir,
      publicDir: effectiveConfig.publicDir
    })
    : null

  async function handleRequest(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`)
    const { pathname } = url

    if (req.method === 'OPTIONS') {
      sendNoContent(res)
      return
    }

    try {
      await localModeReady
      if (serveStaticAsset && !isApiPath(pathname) && serveStaticAsset(req, res, pathname)) return
      const securityResult = await requestSecurity.guard(req, res, pathname)
      if (!securityResult.allowed) return

      const match = apiRouter.resolve(req.method, pathname)
      if (match) {
        await match.handler(req, res, url, match.params)
        return
      }

      sendJson(res, 404, { message: '接口不存在。' })
    } catch (error) {
      // 明确标记为可展示的 4xx 输入错误（如无效 JSON、请求体过大）直接返回可读提示；
      // 其余未预期异常仍做脱敏处理，并用 traceId 关联日志。
      if (error?.expose === true && Number(error.statusCode) >= 400 && Number(error.statusCode) < 500) {
        if (!res.headersSent) {
          sendJson(res, Number(error.statusCode), {
            message: error.message || '请求无效。',
            code: error.code || 'BAD_REQUEST'
          })
        }
        return
      }
      // v1.2（B2）：错误信息脱敏 + traceId 关联日志
      // - 不再把 error.message 直接回前端（可能暴露 SQL 错误、文件路径、Python 子进程堆栈）
      // - 用 traceId 把前端反馈与后端日志关联，便于排查
      const traceId = randomUUID()
      console.error(`[traceId=${traceId}]`, error?.stack || error?.message || String(error))
      if (!res.headersSent) {
        sendJson(res, 500, {
          message: '服务器内部错误，请稍后重试；如需排查请提供 traceId。',
          traceId,
          code: 'INTERNAL_ERROR'
        })
      }
    }
  }

  let closed = false
  return {
    db,
    config: effectiveConfig,
    apiRouter,
    agentFoundation,
    specialGasRepository,
    specialGasService,
    specialGasValidationRunner,
    ready: localModeReady,
    handleRequest,
    scheduleAnalysisWarmup,
    close() {
      if (closed) return
      closed = true
      analysisWarmup.stop()
      gnnRuntime.shutdown?.()
      if (typeof shutdownPythonServices === 'function') shutdownPythonServices()
      else pythonServiceRegistry.shutdown()
      if (ownsDb) {
        db.close()
      }
    }
  }
}

export function createApplicationContext(options = {}) {
  return createRuntime({ ...(options.config || {}), ...options })
}
