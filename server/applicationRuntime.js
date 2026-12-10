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
import { loginRateLimiter, recoveryRateLimiter, analysisRateLimiter } from './middleware/rateLimit.js'
import { createPythonServices } from './runtime/pythonServices.js'
import { createWorkspaceRepository } from './repositories/workspaceRepository.js'
import { createGnnRuntime } from './services/gnn/runtime.js'
import { createAiResponses } from './services/ai/responses.js'
import { createAnalysisWarmup } from './services/analysisWarmup.js'
import { composeAgentFoundation } from './services/agent/composeFoundation.js'
import { seedBundledWorkspaceAccidentsIfNeeded } from './workspaceBootstrap.js'
import { buildApiRouter } from './routes/index.js'
import { createScenarioLru } from './routes/scenarioAnalysis.js'
import { SCENARIO_ANALYSIS_CONFIG } from '../shared/config/scenarioAnalysisConfig.js'
import { DEFAULT_LEC_CONFIG } from '../shared/config/lecConfig.js'
import { DEFAULT_AI_CONFIG } from '../shared/config/aiConfig.js'
import { corsHeaders, parseUtf8JsonChunks } from './httpUtils.js'
import { createWorkbenchCache } from './services/workbench/cache.js'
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
import { createSpecialGasReviewService } from './domains/specialGas/validation/reviewService.js'
import { createSpecialGasValidationRunner } from './domains/specialGas/validation/runValidation.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const DATA_DIR = path.join(__dirname, 'data')
const WORKSPACE_ACCIDENTS_PATH = path.join(__dirname, 'workspace', 'accidents.json')
const GNN_RUNS_DIR = path.join(DATA_DIR, 'gnn-runs')
const AGENT_ARTIFACT_DIR = path.join(DATA_DIR, 'agent-artifacts')
const PYTHON_CACHE_DIR = path.join(DATA_DIR, 'python-cache')
const HUGGINGFACE_CACHE_DIR = path.join(PYTHON_CACHE_DIR, 'huggingface')
const VALIDATION_SNAPSHOT_ROOT = process.env.S4J_VALIDATION_SNAPSHOT_ROOT
  ? path.resolve(process.env.S4J_VALIDATION_SNAPSHOT_ROOT)
  : path.join(__dirname, 'validation', 'snapshots')
const VALIDATION_WORK_ROOT = process.env.S4J_VALIDATION_WORK_ROOT
  ? path.resolve(process.env.S4J_VALIDATION_WORK_ROOT)
  : path.join(__dirname, 'validation', 'work')
const VALIDATION_REPORT_ROOT = process.env.S4J_VALIDATION_REPORT_ROOT
  ? path.resolve(process.env.S4J_VALIDATION_REPORT_ROOT)
  : path.join(__dirname, 'validation', 'reports')
const DB_PATH = process.env.S4J_DB_PATH
  ? path.resolve(process.env.S4J_DB_PATH)
  : path.join(DATA_DIR, 's4j.sqlite')
const PORT = Number(process.env.S4J_BACKEND_PORT || 3030)
const DEFAULT_ANALYSIS_PREWARM_LIMIT = Math.max(0, Number(process.env.S4J_ANALYSIS_PREWARM_LIMIT || 50))
// 预热时计算的溯源字段。留空 [] 表示完整溯源（trace_full:<id>:all），
// 与前端「完整溯源」请求（GET /api/trace/full/:id，无 fields 参数）使用同一缓存键，
// 这样预热结果才能被真实 UI 请求直接复用，达到「只跑一次、关电脑再开仍命中缓存」。
// 注意：完整溯源含 Python BN 推理 + 反事实，首次预热会较重；可用
// S4J_ANALYSIS_PREWARM_LIMIT=0 关闭预热、改走按需懒缓存（点开哪个算哪个，算完落盘复用）。
const TRACE_WARM_FIELDS = []
const BUNDLED_RUNTIME_PYTHON_CANDIDATES = [
  process.env.S4J_BUNDLED_PYTHON,
  path.join(__dirname, '..', '_runtime', 'python', 'python.exe'),
  path.join(__dirname, '..', '_runtime', 'python', 'Scripts', 'python.exe'),
  path.join(__dirname, '..', '_runtime', 'python', 'bin', 'python')
].filter(Boolean)
const PYTHON_SCRIPT_REQUIREMENTS = {
  'bn_service.py': ['pgmpy', 'numpy', 'pandas'],
  'causal_service.py': ['pgmpy'],
  // causal_structural_learning.py 优雅降级: 缺失 pandas/causallearn 时返回专家先验 DAG
  'causal_structural_learning.py': [],
  'report_extract_service.py': ['pypdf', 'pdfplumber'],
  // Keep similarity runtime probe lightweight and let the script self-check
  // sentence-transformers availability on launch.
  'similarity_service.py': [],
  'trend_service.py': ['statsmodels', 'pandas']
}

const DEFAULT_GNN_SOURCE_DIR = process.env.S4J_GNN_SOURCE_DIR || path.join(__dirname, '..', 'accimap_gnn')
const DEFAULT_PYTHON_CANDIDATES = [
  process.env.S4J_PYTHON_PATH,

  path.join(__dirname, '..', '.venv_runtime', 'Scripts', 'python.exe'),
  ...BUNDLED_RUNTIME_PYTHON_CANDIDATES,
  path.join(__dirname, '..', '.venv', 'Scripts', 'python.exe'),
  'python'
].filter(Boolean)

if (!process.env.S4J_PYTHON_PATH) {
  const bundledPython = DEFAULT_PYTHON_CANDIDATES.find((candidate) =>
    candidate && candidate !== 'python' && existsSync(candidate)
  )
  if (bundledPython) {
    process.env.S4J_PYTHON_PATH = bundledPython
  }
}

if (!existsSync(DATA_DIR)) {
  mkdirSync(DATA_DIR, { recursive: true })
}
if (!existsSync(GNN_RUNS_DIR)) {
  mkdirSync(GNN_RUNS_DIR, { recursive: true })
}
if (!existsSync(AGENT_ARTIFACT_DIR)) {
  mkdirSync(AGENT_ARTIFACT_DIR, { recursive: true })
}
if (!existsSync(PYTHON_CACHE_DIR)) {
  mkdirSync(PYTHON_CACHE_DIR, { recursive: true })
}
if (!existsSync(HUGGINGFACE_CACHE_DIR)) {
  mkdirSync(HUGGINGFACE_CACHE_DIR, { recursive: true })
}

const db = new DatabaseSync(DB_PATH)
db.prepare('PRAGMA journal_mode = WAL').get()
const ANALYSIS_CACHE_TYPES = {
  traceFull: 'trace_full',
  reverseTrace: 'reverse_trace',
  forwardPredict: 'forward_predict'
}

let datasetSignatureMetaKey = ''
let datasetSignatureValue = ''
initializeDatabase()
initializeAuthSchema(db)
initializeValidationSchema(db)
initializeSpecialGasSchema(db)
initializeSpecialGasValidationSchema(db)
initializeSpecialGasReportsSchema(db)
const validationRuntime = createValidationRuntime(db, {

  snapshotRoot: VALIDATION_SNAPSHOT_ROOT,
  workRoot: VALIDATION_WORK_ROOT,
  reportRoot: VALIDATION_REPORT_ROOT,
  modelRecords: JSON.parse(readFileSync(path.join(DATA_DIR, 'workbenchModels.json'), 'utf8'))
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
const requestSecurity = createRequestSecurity({
  sessionService,
  sendJson,
  audit: auditLogger
})
const workspaceBootstrap = seedBundledWorkspaceAccidentsIfNeeded({
  db,
  workspacePath: WORKSPACE_ACCIDENTS_PATH
})
if (workspaceBootstrap.seeded) {
  console.log(`[workspace-bootstrap] seeded ${workspaceBootstrap.count} accidents from ${WORKSPACE_ACCIDENTS_PATH}`)
}

function initializeDatabase() {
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

const CACHEABLE_STATIC_ENDPOINTS = new Set([
  '/api/workbench/overview',
  '/api/workbench/accidents',
  '/api/workbench/trust'
])

function sendJson(res, statusCode, payload) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    ...corsHeaders()
  }
  if (
    statusCode === 200 &&
    res.req &&
    (res.req.method === 'GET' || res.req.method === 'HEAD') &&
    CACHEABLE_STATIC_ENDPOINTS.has((res.req.url || '').split('?')[0])
  ) {
    headers['Cache-Control'] = 'public, max-age=60'
  }
  res.writeHead(statusCode, headers)
  res.end(JSON.stringify(payload))
}

function sendAttachment(res, filename, buffer) {
  res.writeHead(200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'Content-Disposition': `attachment; filename="safety-scenario-analysis-report.docx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    ...corsHeaders()
  })
  res.end(buffer)
}

function sendNoContent(res) {
  res.writeHead(204, corsHeaders())
  res.end()
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > 1024 * 1024) {
        req.destroy()
        fail(new Error('请求体超过 1024KB 限制。'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      try {
        const payload = parseUtf8JsonChunks(chunks)
        settled = true
        resolve(payload)
      } catch (error) {
        fail(error)
      }
    })
    req.on('error', fail)
  })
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

function buildScenarioInputFromAccident(accident = {}) {
  return normalizeScenarioInput({
    事故名称: accident.事故名称 || '',
    事故类型: accident.事故类型 || '',
    工艺设备: accident.工艺设备 || '',
    工艺操作: accident.工艺操作 || '',
    单元操作: accident.单元操作 || '',
    运营阶段: accident.运营阶段 || '',
    化工工艺: accident.化工工艺 || '',
    事故等级: accident.事故等级 || '',
    行业: accident.行业 || '',
    直接原因: accident.直接原因 || '',
    间接原因: accident.间接原因 || '',
    经济损失: accident.经济损失 || '',
    死亡人数: accident.死亡人数 || 0,
    受伤人数: accident.受伤人数 || 0,
    accimapCauses: []
  })
}

function toTraceServiceInput(input = {}) {
  return {
    事故名称: input.accidentName || '',
    事故类型: input.accidentType || '',
    工艺设备: input.processEquip || '',
    工艺操作: input.processOperation || '',
    单元操作: input.unitOperation || '',
    运营阶段: input.operationStage || '',
    化工工艺: input.chemProcess || '',
    事故等级: input.accidentLevel || '',
    行业: input.industry || '',
    直接原因: input.directCause || '',
    间接原因: input.indirectCause || '',
    accimapCauses: normalizeAccimapCauseList(input.accimapCauses),
    死亡人数: Number.isFinite(Number(input.deaths)) ? Number(input.deaths) : 0,
    受伤人数: Number.isFinite(Number(input.injuries)) ? Number(input.injuries) : 0,
    经济损失: input.economicLoss || ''
  }
}

function buildTraceFullCacheKey(accidentId, fields = []) {
  const normalizedFields = [...new Set((Array.isArray(fields) ? fields : []).map((item) => String(item).trim()).filter(Boolean))].sort()
  return `${ANALYSIS_CACHE_TYPES.traceFull}:${accidentId}:${normalizedFields.join(',') || 'all'}`
}

function buildScenarioCacheKey(cacheType, input) {

  return `${cacheType}:${hashText(stableStringify(normalizeScenarioInput(input)))}`
}

const {
  getCachedAnalysis,
  saveAnalysisCache,
  clearAnalysisCache,
  getAllAccidents,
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
  pythonServiceRegistry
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
  'gnn-export',
  'gnn-train',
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

const {
  calculateSeverityScore,
  normalizeCauseRecords,
  buildGnnExportPayload,
  startGnnTraining,
  listGnnRuns,
  readRunStatus,
  checkGnnDependencies
} = createGnnRuntime({
  getAllAccidents,
  getPythonExecutable,
  runPythonJson,
  gnnRunsDir: GNN_RUNS_DIR,
  serverDir: __dirname,
  huggingfaceCacheDir: HUGGINGFACE_CACHE_DIR,
  defaultSourceDir: DEFAULT_GNN_SOURCE_DIR,
  writeJsonFile,
  readJsonFile
})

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
  getLegacyProviderResolver: () => legacyProviderResolver
})

const analysisWarmup = createAnalysisWarmup({
  defaultLimit: DEFAULT_ANALYSIS_PREWARM_LIMIT,
  traceWarmFields: TRACE_WARM_FIELDS,
  analysisCacheTypes: ANALYSIS_CACHE_TYPES,
  getAllAccidents,
  calculateSeverityScore,
  getDatasetSignature,
  buildTraceFullCacheKey,
  getCachedAnalysis,
  saveAnalysisCache,
  buildFullTrace,
  buildForwardPredict,
  buildScenarioInputFromAccident,
  buildScenarioCacheKey,
  toTraceServiceInput,
  runPythonService
})
const { scheduleAnalysisWarmup } = analysisWarmup

const AGENT_ENABLED = process.env.AGENT_ENABLED !== '0'
let agentFoundation = null
if (AGENT_ENABLED) {
  const composed = composeAgentFoundation({
    db,
    audit: auditLogger,
    getAllAccidents,
    resolveAccidentReference,
    runPythonService,
    getDatasetSignature,
    artifactDir: AGENT_ARTIFACT_DIR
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
  getAllRiskPoints,
  getDatasetSignature,
  getCaseLibrarySignature: getDatasetSignature,
  sendJson,
  sendAttachment,
  readJsonBody,
  scheduleAnalysisWarmup,
  saveAccidents,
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
  scenarioCache: scenarioAnalysisCache,
  cache: workbenchCache,
  algorithmVersion: WORKBENCH_ALGORITHM_VERSION,
  baseJobs: workbenchBaseJobs,
  deepJobs: workbenchDeepJobs,
  buildBaseBundle,
  buildDeepVerifiedBundle,
  createWorkbenchReportDocx,
  buildReverseTrace,
  buildForwardPredict,
  runPythonService,
  specialGasService,
  specialGasReviewService,
  specialGasValidationRunner,
  loginRateLimiter,
  recoveryRateLimiter,
  analysisRateLimiter,
  agent: agentFoundation
})

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`)
  const { pathname } = url

  if (req.method === 'OPTIONS') {
    sendNoContent(res)
    return
  }

  try {
    const securityResult = await requestSecurity.guard(req, res, pathname)
    if (!securityResult.allowed) return

    const match = apiRouter.resolve(req.method, pathname)
    if (match) {
      await match.handler(req, res, url, match.params)
      return
    }

    sendJson(res, 404, { message: '接口不存在。' })
  } catch (error) {
    // v1.2（B2）：错误信息脱敏 + traceId 关联日志
    // - 不再把 error.message 直接回前端（可能暴露 SQL 错误、文件路径、Python 子进程堆栈）
    // - 用 traceId 把前端反馈与后端日志关联，便于排查
    const traceId = randomUUID()
    console.error(`[traceId=${traceId}]`, error?.stack || error?.message || String(error))
    sendJson(res, 500, {
      message: '服务器内部错误，请稍后重试；如需排查请提供 traceId。',
      traceId,
      code: 'INTERNAL_ERROR'
    })
  }
}

export function createApplicationContext() {
  return {
    db,
    apiRouter,
    specialGasRepository,
    specialGasService,
    specialGasValidationRunner,
    handleRequest,
    scheduleAnalysisWarmup,
    close() {
      analysisWarmup.stop()
      pythonServiceRegistry.shutdown()
      db.close()
    }
  }
}
