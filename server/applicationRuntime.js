import http from 'node:http'
import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

import { SECONDARY_CAUSES } from '../shared/config/accimapLevels.js'
import {
  buildSensorEvidenceFromPayload,
  computeAccimapBnInference,
  computeAccimapBnIntervention,
  findSimilarAccimapCases,
  summarizeAccimapValidation
} from '../shared/services/accimapInference.js'
import { normalizeText, parseEconomicLoss, toSafeNumber } from '../shared/utils/dataFormat.js'
import { buildReverseTrace } from './reverseTraceService.js'
import { buildForwardPredict } from './forwardPredictService.js'
import { buildFullTrace, clearTraceCache } from './traceService.js'
import { buildAccidentFromReportText } from './reportImportService.js'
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
import {
  PythonWorkerPool,
  createPythonExecutableResolver,
  createPythonUtf8Env,
  ensurePythonServiceOk
} from './pythonRuntime.js'
import { createPythonServiceRegistry } from './runtime/pythonServiceRegistry.js'
import {
  buildPythonImportCheckScript,
  buildSimilarityFallbackMatrix,
  buildTrendForecastResponse
} from './serviceFallbacks.js'
import { seedBundledWorkspaceAccidentsIfNeeded } from './workspaceBootstrap.js'
import { buildApiRouter } from './routes/index.js'
import { createScenarioLru } from './routes/scenarioAnalysis.js'
import { SCENARIO_ANALYSIS_CONFIG } from '../shared/config/scenarioAnalysisConfig.js'
import { DEFAULT_LEC_CONFIG } from '../shared/config/lecConfig.js'
import { DEFAULT_AI_CONFIG, shouldUseReasoningEffort } from '../shared/config/aiConfig.js'
import { corsHeaders, parseUtf8JsonChunks } from './httpUtils.js'
import { createWorkbenchCache } from './services/workbench/cache.js'
import { getWorkbenchTrustRuntime as loadWorkbenchTrustRuntime } from './services/workbench/trustRuntime.js'
import { WORKBENCH_ALGORITHM_VERSION } from './services/workbench/overview.js'
import { createJobManager } from './services/workbench/jobManager.js'
import { buildBaseBundle, buildDeepVerifiedBundle } from './services/workbench/analysisBundle.js'
import { buildHistoricalRiskSummary } from './services/workbench/historicalRisk.js'
import { createWorkbenchReportDocx } from './services/workbench/reportExport.js'
import { initializeSpecialGasSchema } from './domains/specialGas/schema.js'
import { createSpecialGasRepository } from './domains/specialGas/repository.js'
import { createSpecialGasCatalogRegistry } from './domains/specialGas/catalogRegistry.js'
import { createSpecialGasService } from './domains/specialGas/application/service.js'
import { initializeSpecialGasValidationSchema } from './domains/specialGas/validation/schema.js'
import { initializeSpecialGasReportsSchema } from './domains/specialGas/reports/schema.js'
import { createSpecialGasReviewService } from './domains/specialGas/validation/reviewService.js'
import { createSpecialGasValidationRunner } from './domains/specialGas/validation/runValidation.js'
import { createSecretStore } from './security/secretStore.js'
import { createAgentSessionRepository } from './services/agent/sessionRepository.js'
import { createProviderProfileRepository } from './services/agent/providerProfileRepository.js'
import { createToolRegistry } from './services/agent/toolRegistry.js'
import { createAgentPolicyEngine } from './services/agent/policyEngine.js'
import { createToolExecutor } from './services/agent/toolExecutor.js'
import { createConfirmationRepository } from './services/agent/confirmationRepository.js'
import { createArtifactRepository } from './services/agent/artifactRepository.js'
import { createUiIntentRegistry } from './services/agent/uiIntentRegistry.js'
import { registerWriteTools } from './services/agent/tools/writeTools.js'
import { createPlaybookRegistry } from './services/agent/playbookRegistry.js'
import { createIntentRouter } from './services/agent/intentRouter.js'
import { createContextBuilder } from './services/agent/contextBuilder.js'
import { createAgentOrchestrator } from './services/agent/orchestrator.js'
import { createRunEventBus } from './services/agent/runEventBus.js'
import { createRunCoordinator } from './services/agent/runCoordinator.js'
import { createMockProvider } from './services/agent/provider/mock.js'
import { createProviderResolver } from './services/agent/provider/index.js'
import { callLegacyLlm } from './services/agent/provider/legacyLlmFacade.js'
import { registerCoreAgentTools, registerBnAgentTools, registerResearchAgentTools } from './services/agent/tools/index.js'
import { createBnModelRepository } from './services/agent/bnModelRepository.js'
import { hasPermission } from './auth/permissions.js'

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
const activeGnnJobs = new Map()
const ANALYSIS_CACHE_TYPES = {
  traceFull: 'trace_full',
  reverseTrace: 'reverse_trace',
  forwardPredict: 'forward_predict'
}

let datasetSignatureMetaKey = ''
let datasetSignatureValue = ''
let analysisWarmupTimer = null
let analysisWarmupRunning = false
let analysisWarmupPendingReason = null
const pythonExecutableCache = new Map()
const defaultPythonExecutableResolver = createPythonExecutableResolver({
  candidates: DEFAULT_PYTHON_CANDIDATES
})
const scriptPythonExecutableResolvers = new Map(
  Object.entries(PYTHON_SCRIPT_REQUIREMENTS).map(([scriptName, requiredModules]) => ([
    scriptName,
    createPythonExecutableResolver({
      candidates: DEFAULT_PYTHON_CANDIDATES,
      requiredModules
    })
  ]))
)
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

function getCachedAnalysis(cacheType, cacheKey, datasetSignature) {
  const row = db.prepare(`
    SELECT result_json, updated_at, elapsed_ms
    FROM analysis_cache
    WHERE cache_type = ? AND cache_key = ? AND dataset_signature = ?
  `).get(cacheType, cacheKey, datasetSignature)

  if (!row) {
    return null
  }

  return {
    result: JSON.parse(row.result_json),
    updatedAt: row.updated_at,
    elapsedMs: row.elapsed_ms
  }
}

function saveAnalysisCache({ cacheType, cacheKey, datasetSignature, accidentId = null, payload = {}, result, status = 'ok', elapsedMs = null }) {
  const nowIso = new Date().toISOString()
  db.prepare(`
    INSERT INTO analysis_cache (
      cache_key, cache_type, dataset_signature, accident_id,
      payload_json, result_json, status, elapsed_ms, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(cache_key) DO UPDATE SET
      cache_type = excluded.cache_type,
      dataset_signature = excluded.dataset_signature,
      accident_id = excluded.accident_id,
      payload_json = excluded.payload_json,
      result_json = excluded.result_json,
      status = excluded.status,
      elapsed_ms = excluded.elapsed_ms,
      updated_at = excluded.updated_at
  `).run(
    cacheKey,
    cacheType,
    datasetSignature,
    accidentId == null ? null : String(accidentId),
    JSON.stringify(payload),
    JSON.stringify(result),
    status,
    elapsedMs == null ? null : Number(elapsedMs),
    nowIso,
    nowIso
  )
}

function clearAnalysisCache() {
  return db.prepare('DELETE FROM analysis_cache').run().changes ?? 0
}

function getAllAccidents() {
  return db.prepare('SELECT payload FROM accidents ORDER BY imported_at ASC, external_id ASC')
    .all()
    .map((row) => JSON.parse(row.payload))
}

function getAccidentName(accident) {
  return accident?.['事故名称'] || ''
}

let selectAccidentByExternalIdStmt = null

function getAccidentByExternalId(externalId) {
  if (!selectAccidentByExternalIdStmt) {
    selectAccidentByExternalIdStmt = db.prepare('SELECT payload FROM accidents WHERE external_id = ?')
  }
  const row = selectAccidentByExternalIdStmt.get(String(externalId))
  if (!row?.payload) return null
  try {
    return JSON.parse(row.payload)
  } catch {
    return null
  }
}

function resolveAccidentReference(reference = {}) {
  const accidentId = Number(reference?.accidentId)
  const accidentName = normalizeText(reference?.accidentName)
  let accident = Number.isFinite(accidentId) ? getAccidentByExternalId(accidentId) : null
  let accidents = null
  const allAccidents = () => {
    if (!accidents) accidents = getAllAccidents()
    return accidents
  }

  if (!accident && accidentName) {
    const items = allAccidents()
    accident = items.find((item) => normalizeText(getAccidentName(item)) === accidentName)
      || items.find((item) => normalizeText(getAccidentName(item)).includes(accidentName))
      || null
  }

  return {
    get accidents() {
      return allAccidents()
    },
    accident: accident || reference?.accident || null
  }
}

function getAllRiskPoints() {
  return db.prepare('SELECT payload FROM risk_points ORDER BY risk_score DESC, updated_at DESC, created_at DESC')
    .all()
    .map((row) => JSON.parse(row.payload))
}

function getLecConfig() {
  const row = db.prepare('SELECT payload FROM lec_config WHERE id = 1').get()
  return row ? JSON.parse(row.payload) : DEFAULT_LEC_CONFIG
}

function getAiConfig(includeSecrets = false) {
  const row = db.prepare('SELECT payload FROM ai_config WHERE id = 1').get()
  const config = row ? JSON.parse(row.payload) : DEFAULT_AI_CONFIG
  const resolved = {
    provider: config.provider || DEFAULT_AI_CONFIG.provider,
    baseUrl: config.baseUrl || DEFAULT_AI_CONFIG.baseUrl,
    model: config.model || DEFAULT_AI_CONFIG.model,
    apiKey: process.env.OPENAI_API_KEY || config.apiKey || '',
    reasoningEffort: config.reasoningEffort || DEFAULT_AI_CONFIG.reasoningEffort
  }

  if (includeSecrets) {
    return resolved
  }

  return {
    provider: resolved.provider,
    baseUrl: resolved.baseUrl,
    model: resolved.model,
    reasoningEffort: resolved.reasoningEffort,
    hasApiKey: Boolean(resolved.apiKey),
    apiKeyPreview: resolved.apiKey ? `${resolved.apiKey.slice(0, 6)}...${resolved.apiKey.slice(-4)}` : ''
  }
}

function saveAiConfig(config) {
  const current = getAiConfig(true)
  const nextConfig = {
    ...current,
    ...config,
    apiKey: typeof config.apiKey === 'string' ? config.apiKey.trim() : current.apiKey
  }
  db.prepare(`
    INSERT INTO ai_config (id, payload, updated_at)
    VALUES (1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
  `).run(JSON.stringify(nextConfig), new Date().toISOString())

  return getAiConfig(false)
}

function saveAccidents(accidents, sourceName = 'manual-import') {
  const importedAt = new Date().toISOString()
  let totalChanges = 0
  db.exec('BEGIN')
  try {
    const stmt = db.prepare(`
      INSERT INTO accidents (external_id, source_name, payload, imported_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(external_id) DO UPDATE SET
        source_name = excluded.source_name,
        payload = excluded.payload,
        imported_at = excluded.imported_at
      WHERE accidents.source_name <> excluded.source_name
        OR accidents.payload <> excluded.payload
    `)
    accidents.forEach((accident, index) => {
      const externalId = String(accident.id ?? index + 1)
      const runResult = stmt.run(externalId, sourceName, JSON.stringify(accident), importedAt)
      totalChanges += runResult?.changes ?? 0
    })
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  if (totalChanges > 0) {
    clearAnalysisCache()
    invalidateAnalysisState()
  }

  return {
    changed: totalChanges > 0,
    changes: totalChanges
  }
}

function saveRiskPoint(point) {
  const payload = {
    ...point,
    updatedAt: point.updatedAt || new Date().toISOString()
  }
  db.prepare(`
    INSERT INTO risk_points (id, name, risk_score, payload, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      risk_score = excluded.risk_score,
      payload = excluded.payload,
      updated_at = excluded.updated_at
  `).run(
    payload.id,
    payload.name || '',
    Number(payload.residualRiskValue ?? payload.initialRiskValue ?? payload.D ?? 0),
    JSON.stringify(payload),
    payload.createdAt || new Date().toISOString(),
    payload.updatedAt
  )
  return payload
}

function deleteRiskPoint(id) {
  db.prepare('DELETE FROM risk_points WHERE id = ?').run(id)
}

function clearWorkspaceData() {
  db.exec('DELETE FROM accidents')
  db.exec('DELETE FROM risk_points')
  clearAnalysisCache()
  invalidateAnalysisState()
}

function getWarmupAccidents(limit = DEFAULT_ANALYSIS_PREWARM_LIMIT) {
  if (limit <= 0) {
    return []
  }

  return getAllAccidents()
    .slice()
    .sort((a, b) => calculateSeverityScore(b) - calculateSeverityScore(a) || Number(b.id || 0) - Number(a.id || 0))
    .slice(0, limit)
}

async function warmPersistentAnalysisCache(reason = 'startup') {
  if (analysisWarmupRunning) {
    analysisWarmupPendingReason = reason
    return
  }

  const accidents = getWarmupAccidents(DEFAULT_ANALYSIS_PREWARM_LIMIT)
  if (!accidents.length) {
    return
  }

  analysisWarmupRunning = true
  const startedAt = Date.now()
  const datasetSignature = getDatasetSignature()

  let traceReady = 0
  let predictReady = 0

  console.log(`[analysis-cache] Warm-up started (${reason}) for ${accidents.length} accidents`)

  try {
    for (const accident of accidents) {
      const traceCacheKey = buildTraceFullCacheKey(accident.id, TRACE_WARM_FIELDS)
      if (!getCachedAnalysis(ANALYSIS_CACHE_TYPES.traceFull, traceCacheKey, datasetSignature)) {
        const traceStartedAt = Date.now()
        try {
          const traceResult = await buildFullTrace(Number(accident.id), {
            fields: TRACE_WARM_FIELDS,
            runPythonService,
            getAllAccidents
          })
          if (traceResult) {
            saveAnalysisCache({
              cacheType: ANALYSIS_CACHE_TYPES.traceFull,
              cacheKey: traceCacheKey,
              datasetSignature,
              accidentId: accident.id,
              payload: { accidentId: Number(accident.id), fields: TRACE_WARM_FIELDS },
              result: traceResult,
              elapsedMs: Date.now() - traceStartedAt
            })
          }
        } catch (error) {
          console.warn(`[analysis-cache] trace_full warm-up failed for accident ${accident.id}:`, error.message)
        }
      }
      traceReady++

      const predictInput = buildScenarioInputFromAccident(accident)
      const predictCacheKey = buildScenarioCacheKey(ANALYSIS_CACHE_TYPES.forwardPredict, predictInput)
      if (!getCachedAnalysis(ANALYSIS_CACHE_TYPES.forwardPredict, predictCacheKey, datasetSignature)) {
        const predictStartedAt = Date.now()
        try {
          const predictResult = await buildForwardPredict(toTraceServiceInput(predictInput), {
            runPythonService,
            getAllAccidents,
            enableBn: false
          })
          if (predictResult) {
            saveAnalysisCache({
              cacheType: ANALYSIS_CACHE_TYPES.forwardPredict,
              cacheKey: predictCacheKey,
              datasetSignature,
              accidentId: accident.id,
              payload: predictInput,
              result: predictResult,
              elapsedMs: Date.now() - predictStartedAt
            })
          }
        } catch (error) {
          console.warn(`[analysis-cache] forward_predict warm-up failed for accident ${accident.id}:`, error.message)
        }
      }
      predictReady++
      // 让步事件循环，避免预热期间长时间占满 CPU 而饿死首次页面请求
      await new Promise((resolve) => setImmediate(resolve))
    }
  } finally {
    analysisWarmupRunning = false
    console.log(`[analysis-cache] Warm-up complete in ${Date.now() - startedAt}ms (trace=${traceReady}, predict=${predictReady})`)
    if (analysisWarmupPendingReason) {
      const nextReason = analysisWarmupPendingReason
      analysisWarmupPendingReason = null
      scheduleAnalysisWarmup(nextReason)
    }
  }
}

function scheduleAnalysisWarmup(reason = 'startup') {
  if (analysisWarmupTimer) {
    clearTimeout(analysisWarmupTimer)
  }
  analysisWarmupTimer = setTimeout(() => {
    analysisWarmupTimer = null
    void warmPersistentAnalysisCache(reason)
  }, 1200)
}

const SECONDARY_CAUSE_MAP = new Map(SECONDARY_CAUSES.map((cause) => [cause.num, cause]))

function calculateSeverityScore(accident) {
  const deaths = toSafeNumber(accident.死亡人数)
  const injuries = toSafeNumber(accident.受伤人数)
  const loss = parseEconomicLoss(accident.经济损失) ?? 0

  let score = 20
  score += Math.min(40, deaths * 10)
  score += Math.min(20, injuries * 2)
  score += Math.min(20, Math.round(loss / 50))
  return Math.max(0, Math.min(100, score))
}

function normalizeCauseRecords(accident) {
  const rawRecords = Array.isArray(accident.accimapCauseRecords)
    ? accident.accimapCauseRecords
    : Array.isArray(accident.accimapCauses)
      ? accident.accimapCauses.map((num) => ({ num, source: 'manual', confidence: 1 }))
      : []

  return rawRecords
    .map((entry) => {
      const causeNum = Number(entry?.num ?? entry)
      const cause = SECONDARY_CAUSE_MAP.get(causeNum)
      if (!cause) return null
      return {
        num: cause.num,
        levelId: cause.levelId,
        label: cause.label,
        source: entry?.source || 'manual',
        confidence: Number(entry?.confidence ?? 1)
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.levelId - a.levelId || a.num - b.num)
}

function buildGraphEdges(causeRecords) {
  const levelGroups = new Map()
  causeRecords.forEach((record) => {
    if (!levelGroups.has(record.levelId)) {
      levelGroups.set(record.levelId, [])
    }
    levelGroups.get(record.levelId).push(record)
  })

  const levels = [...levelGroups.keys()].sort((a, b) => b - a)
  const edges = []
  for (let i = 0; i < levels.length - 1; i++) {
    const current = levelGroups.get(levels[i]) || []
    const next = levelGroups.get(levels[i + 1]) || []
    current.forEach((source) => {
      next.forEach((target) => {
        edges.push([source.num, target.num])
      })
    })
  }
  return edges
}

function buildAdjMatrix(edges) {
  const size = SECONDARY_CAUSES.length
  const matrix = Array.from({ length: size }, () => Array.from({ length: size }, () => 0))
  edges.forEach(([source, target]) => {
    if (source >= 1 && source <= size && target >= 1 && target <= size) {
      matrix[source - 1][target - 1] = 1
    }
  })
  return matrix
}

function buildGnnGraphs(accidents) {
  return accidents.map((accident) => {
    const causeRecords = normalizeCauseRecords(accident)
    const activeNodes = causeRecords.map((item) => item.num)
    const edges = buildGraphEdges(causeRecords)
    const severity = {
      deaths: toSafeNumber(accident.死亡人数),
      injuries: toSafeNumber(accident.受伤人数),
      economic_loss: parseEconomicLoss(accident.经济损失) ?? 0,
      severity_score: calculateSeverityScore(accident)
    }

    return {
      accident_id: String(accident.id ?? ''),
      accident_name: accident.事故名称 || '',
      accident_date: accident.时间 || '',
      accident_type: accident.事故类型 || '',
      source_unit: accident.涉事单位 || '',
      source_province: accident.省份 || '',
      severity,
      active_nodes: activeNodes,
      node_mapping: Object.fromEntries(activeNodes.map((num) => [`C${num}`, num])),
      nodes: causeRecords,
      edges,
      adj_matrix: buildAdjMatrix(edges)
    }
  })
}

function buildGnnExportPayload() {
  const accidents = getAllAccidents()
  const graphs = buildGnnGraphs(accidents)
  return {
    exportedAt: new Date().toISOString(),
    count: accidents.length,
    causeCatalog: SECONDARY_CAUSES,
    graphs,
    trainingHints: {
      recommendedSource: DEFAULT_GNN_SOURCE_DIR,
      requiredFiles: ['config.py', 'data/load_real.py', 'train/trainer.py', 'analysis/causal_chains.py'],

      note: 'The exported graphs already contain active_nodes, edges, and adj_matrix for downstream Python training.'
    }
  }
}

function collectTopValues(accidents, field, limit = 5) {
  const counter = new Map()
  accidents.forEach((item) => {
    const value = normalizeText(item[field])
    if (!value) return
    counter.set(value, (counter.get(value) || 0) + 1)
  })

  return [...counter.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([value, count]) => ({ value, count }))
}

function filterAccidentsByKeyword(accidents, keyword) {
  const normalizedKeyword = normalizeText(keyword)
  if (!normalizedKeyword) return accidents

  return accidents.filter((item) => {
    const fields = [
      item.事故名称,
      item.涉事单位,
      item.事故类型,
      item.直接原因,
      item.间接原因,
      item.工艺设备,
      item.单元操作,
      item.工艺操作,
      item.运营阶段,
      item.行业,
      item.化工工艺
    ]
      .map(normalizeText)
      .filter(Boolean)
      .join(' ')

    return fields.includes(normalizedKeyword)
  })
}

function logAiRun(kind, requestPayload, responsePayload) {
  db.prepare(`
    INSERT INTO ai_runs (kind, request_payload, response_payload, created_at)
    VALUES (?, ?, ?, ?)
  `).run(kind, JSON.stringify(requestPayload), JSON.stringify(responsePayload), new Date().toISOString())
}

function createRunId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
}

function createOneShotPythonPool(definition) {
  return {
    request(payload, timeoutMs = definition.timeoutMs) {
      return new Promise((resolve, reject) => {
        const pythonExecutable = getPythonExecutable(definition.scriptName)
        const scriptPath = path.join(__dirname, definition.scriptName)
        const child = spawn(pythonExecutable, [scriptPath], {
          cwd: __dirname,
          env: createPythonUtf8Env({
            ...process.env,
            HF_HOME: process.env.HF_HOME || HUGGINGFACE_CACHE_DIR,
            TRANSFORMERS_CACHE: process.env.TRANSFORMERS_CACHE || HUGGINGFACE_CACHE_DIR
          }),
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe']
        })

        let stdout = ''
        let stderr = ''
        let timer = null
        let settled = false
        const finish = (error, result) => {
          if (settled) return
          settled = true
          if (timer) clearTimeout(timer)
          if (error) reject(error)
          else resolve(result)
        }

        if (timeoutMs > 0) {
          timer = setTimeout(() => {
            child.kill()
            finish(new Error('Python ' + definition.scriptName + ' timed out after ' + timeoutMs + 'ms'))
          }, timeoutMs)
        }

        child.stdout.on('data', (chunk) => { stdout += chunk.toString() })
        child.stderr.on('data', (chunk) => { stderr += chunk.toString() })
        child.on('error', (error) => finish(error))
        child.stdin.on('error', () => { /* ignore EPIPE */ })
        child.on('close', (code) => {
          if (code !== 0) {
            finish(new Error(stderr || stdout || 'Python exited with code ' + code))
            return
          }
          try {
            finish(null, ensurePythonServiceOk(JSON.parse(stdout.trim()), definition.scriptName))
          } catch (error) {
            finish(error)
          }
        })

        try {
          child.stdin.write(JSON.stringify(payload || {}))
          child.stdin.end()
        } catch (error) {
          finish(error)
        }
      })
    },
    shutdown() {}
  }
}

function getPythonExecutable(scriptName = '') {
  const cacheKey = scriptName || '__default__'
  const cached = pythonExecutableCache.get(cacheKey)
  if (cached?.error) throw cached.error
  if (cached?.executable) return cached.executable

  const resolver = scriptName ? scriptPythonExecutableResolvers.get(scriptName) : null
  try {
    const executable = (resolver || defaultPythonExecutableResolver)()
    pythonExecutableCache.set(cacheKey, { executable })
    return executable
  } catch (error) {
    const normalizedError = error instanceof Error ? error : new Error(String(error))
    pythonExecutableCache.set(cacheKey, { error: normalizedError })
    throw normalizedError
  }
}

function hasPythonRuntimeForScript(scriptName = '') {
  try {
    getPythonExecutable(scriptName)
    return true
  } catch {
    return false
  }
}

const pythonServiceRegistry = createPythonServiceRegistry({
  serverDir: __dirname,
  candidates: DEFAULT_PYTHON_CANDIDATES,
  poolFactory: ({ definition }) => definition.transport === 'one-shot'
    ? createOneShotPythonPool(definition)
    : new PythonWorkerPool({
      scriptName: definition.scriptName,
      scriptDir: __dirname,
      getPythonExecutable: () => {
        try {
          return getPythonExecutable(definition.scriptName)
        } catch (error) {
          if (!definition.allowBasePythonFallback) throw error
          return getPythonExecutable('')
        }
      },
      env: {
        ...process.env,
        HF_HOME: process.env.HF_HOME || HUGGINGFACE_CACHE_DIR,
        TRANSFORMERS_CACHE: process.env.TRANSFORMERS_CACHE || HUGGINGFACE_CACHE_DIR
      },
      poolSize: definition.poolSize,
      idleTimeoutMs: definition.idleTimeoutMs
    })
})

pythonServiceRegistry.register({
  id: 'similarity',
  scriptName: 'similarity_worker.py',
  requiredModules: ['sentence_transformers'],
  timeoutMs: 120000,
  poolSize: 1
})
pythonServiceRegistry.register({
  id: 'bn',
  scriptName: 'bn_service.py',
  requiredModules: ['pgmpy', 'numpy', 'pandas'],
  timeoutMs: 120000,
  poolSize: 1
})
pythonServiceRegistry.register({
  id: 'trend',
  scriptName: 'trend_service.py',
  requiredModules: ['statsmodels', 'pandas'],
  timeoutMs: 120000,
  poolSize: 1
})
pythonServiceRegistry.register({
  id: 'causal',
  scriptName: 'causal_service.py',
  requiredModules: ['pgmpy'],
  timeoutMs: 120000,
  poolSize: 1,
  allowBasePythonFallback: true
})
pythonServiceRegistry.register({
  id: 'causal-structural',
  scriptName: 'causal_structural_learning.py',
  requiredModules: [],
  timeoutMs: 120000,
  poolSize: 1
})
pythonServiceRegistry.register({
  id: 'report-extract',
  scriptName: 'report_extract_service.py',
  requiredModules: ['pypdf', 'pdfplumber'],
  timeoutMs: 120000,
  transport: 'one-shot'
})
pythonServiceRegistry.register({
  id: 'special-gas',
  scriptName: 'python/special_gas/special_gas_worker.py',
  requiredModules: [],
  timeoutMs: 120000,
  poolSize: 1
})
const PYTHON_SERVICE_BY_SCRIPT = Object.freeze({
  'similarity_service.py': 'similarity',
  'similarity_worker.py': 'similarity',
  'bn_service.py': 'bn',
  'trend_service.py': 'trend',
  'causal_service.py': 'causal',
  'causal_structural_learning.py': 'causal-structural',
  'report_extract_service.py': 'report-extract',
  'special_gas_worker.py': 'special-gas',
  'special_gas_service.py': 'special-gas'
})

function runPythonService(scriptName, payload, timeoutMs = 0) {
  const serviceId = PYTHON_SERVICE_BY_SCRIPT[scriptName]
  if (!serviceId) {
    const error = new Error(`Python service is not registered for script: ${scriptName}`)
    error.code = 'PYTHON_SERVICE_NOT_REGISTERED'
    return Promise.reject(error)
  }
  return pythonServiceRegistry.run(serviceId, payload, timeoutMs)
}

function runPythonJson(args) {
  return new Promise((resolve, reject) => {
    const pythonExecutable = getPythonExecutable()
    const child = spawn(pythonExecutable, args, {
      cwd: path.resolve(__dirname, '..'),
      env: createPythonUtf8Env({
        ...process.env,
        HF_HOME: process.env.HF_HOME || HUGGINGFACE_CACHE_DIR,
        TRANSFORMERS_CACHE: process.env.TRANSFORMERS_CACHE || HUGGINGFACE_CACHE_DIR
      }),
      windowsHide: true
    })

    let stdout = ''
    let stderr = ''

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString()
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })

    child.on('error', reject)
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(stderr || stdout || `Python exited with code ${code}`))
        return
      }

      try {
        resolve(JSON.parse(stdout.trim()))
      } catch {
        reject(new Error(stdout || 'Python output is not valid JSON.'))
      }
    })
  })
}

async function checkGnnDependencies() {
  const script = `
import importlib.util, json
modules = ['torch', 'torch_geometric', 'numpy', 'pandas', 'openpyxl', 'networkx', 'matplotlib', 'seaborn', 'sklearn', 'pyswarm']
result = {name: bool(importlib.util.find_spec(name)) for name in modules}
missing = [name for name, ok in result.items() if not ok]
print(json.dumps({'modules': result, 'missing': missing}))
  `.trim()
  return runPythonJson(['-c', script])
}

function getRunDir(runId) {
  return path.join(GNN_RUNS_DIR, runId)
}

function writeRunStatus(runId, payload) {
  const runDir = getRunDir(runId)
  if (!existsSync(runDir)) {
    mkdirSync(runDir, { recursive: true })
  }
  writeJsonFile(path.join(runDir, 'status.json'), payload)
}

function readRunStatus(runId) {
  return readJsonFile(path.join(getRunDir(runId), 'status.json'), null)
}

function listGnnRuns() {
  return readdirSync(GNN_RUNS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => readRunStatus(entry.name))
    .filter(Boolean)
    .sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')))
}

async function startGnnTraining(options = {}) {
  const exportPayload = buildGnnExportPayload()
  const dependencyStatus = await checkGnnDependencies()
  const runId = createRunId('gnn')
  const runDir = getRunDir(runId)
  mkdirSync(runDir, { recursive: true })

  const statusBase = {
    runId,
    startedAt: new Date().toISOString(),
    pythonExecutable: getPythonExecutable(),
    sourceDir: options.sourceDir || DEFAULT_GNN_SOURCE_DIR,
    syntheticCount: Number(options.syntheticCount || 100),
    dependencyStatus
  }

  const inputFile = path.join(runDir, 'input_graphs.json')
  const outputFile = path.join(runDir, 'result.json')
  writeJsonFile(inputFile, exportPayload.graphs)

  if (dependencyStatus.missing.length > 0) {
    const blockedStatus = {
      ...statusBase,
      status: 'blocked',
      message: 'GNN 依赖缺失，请先安装所需的 Python 包后再开始训练。'
    }
    writeRunStatus(runId, blockedStatus)
    return blockedStatus
  }

  const pythonExecutable = getPythonExecutable()
  const scriptPath = path.join(__dirname, 'gnn_train_bridge.py')
  const child = spawn(
    pythonExecutable,
    [
      scriptPath,
      '--input', inputFile,
      '--output', outputFile,
      '--source-dir', options.sourceDir || DEFAULT_GNN_SOURCE_DIR,
      '--synthetic-count', String(Number(options.syntheticCount || 100))
    ],
    {
      cwd: path.resolve(__dirname, '..'),
      env: createPythonUtf8Env({
        ...process.env,
        HF_HOME: process.env.HF_HOME || HUGGINGFACE_CACHE_DIR,
        TRANSFORMERS_CACHE: process.env.TRANSFORMERS_CACHE || HUGGINGFACE_CACHE_DIR
      }),
      windowsHide: true

    }
  )

  activeGnnJobs.set(runId, child)
  let stdout = ''
  let stderr = ''

  const runningStatus = {
    ...statusBase,
    status: 'running',
    message: '训练已开始。'
  }
  writeRunStatus(runId, runningStatus)

  child.stdout.on('data', (chunk) => {
    stdout += chunk.toString()
  })
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString()
  })
  child.on('close', (code) => {
    activeGnnJobs.delete(runId)
    const result = readJsonFile(outputFile, null)
    const nextStatus = {
      ...statusBase,
      finishedAt: new Date().toISOString(),
      status: code === 0 && result ? 'completed' : 'failed',
      message: code === 0 && result ? '训练已完成。' : (stderr || stdout || `训练进程已退出，状态码 ${code}`),
      result
    }
    writeRunStatus(runId, nextStatus)
  })

  child.on('error', (error) => {
    activeGnnJobs.delete(runId)
    writeRunStatus(runId, {
      ...statusBase,
      finishedAt: new Date().toISOString(),
      status: 'failed',
      message: error.message
    })
  })

  return runningStatus
}

function extractResponseText(responsePayload) {
  if (typeof responsePayload?.output_text === 'string' && responsePayload.output_text.trim()) {
    return responsePayload.output_text.trim()
  }

  const textParts = []
  const outputItems = Array.isArray(responsePayload?.output) ? responsePayload.output : []
  outputItems.forEach((item) => {
    const content = Array.isArray(item?.content) ? item.content : []
    content.forEach((block) => {
      if (typeof block?.text === 'string') {
        textParts.push(block.text)
      }
    })
  })

  return textParts.join('\n').trim()
}

function parseJsonLoose(text, fallback) {
  if (!text) return fallback
  try {
    return JSON.parse(text)
  } catch {
    const fenced = text.match(/```json\s*([\s\S]*?)```/i) || text.match(/```([\s\S]*?)```/i)
    if (fenced?.[1]) {
      try {
        return JSON.parse(fenced[1].trim())
      } catch {
      }
    }

    const firstBrace = text.indexOf('{')
    const lastBrace = text.lastIndexOf('}')
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(text.slice(firstBrace, lastBrace + 1))
      } catch {
      }
    }
    return fallback
  }
}

async function callResponsesApi({ systemPrompt, userPrompt }) {
  // 优先走新 Provider 适配器；无真实 profile 时 callLegacyLlm 返回 null，
  // 自动回退到下方旧直连路径，保持 /api/ai/* 兼容性。
  if (legacyProviderResolver) {
    try {
      const text = await callLegacyLlm({
        systemPrompt,
        userPrompt,
        providerResolver: legacyProviderResolver
      })
      if (text) return text
    } catch (error) {
      // 落到旧直连兜底
    }
  }

  const config = getAiConfig(true)
  if (!config.apiKey || !config.model) {
    return null
  }

  const response = await fetch(`${config.baseUrl.replace(/\/$/, '')}/responses`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',

      Authorization: `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({
      model: config.model,
      input: [
        {
          role: 'system',
          content: [{ type: 'input_text', text: systemPrompt }]
        },
        {
          role: 'user',
          content: [{ type: 'input_text', text: userPrompt }]
        }
      ],
      // v1.2（C5）：reasoning_effort 仅对 OpenAI o 系列推理模型有效，避免在 gpt-4o 等模型上误传
      reasoning: config.reasoningEffort && shouldUseReasoningEffort(config.model)
        ? { effort: config.reasoningEffort }
        : undefined
    })
  })

  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(payload?.error?.message || payload?.message || `LLM request failed: ${response.status}`)
  }
  return extractResponseText(payload)
}

async function createTraceAiResponse(body) {
  const accidents = getAllAccidents()
  const accident = accidents.find((item) =>
    String(item.id) === String(body.accidentId) || normalizeText(item.事故名称) === normalizeText(body.accidentName)
  )

  const fallback = {
    source: 'fallback',
    mode: 'trace',
    matched: Boolean(accident),
    summary: accident ? `${accident.事故名称}。该溯源结果基于本地事故数据集自动生成。` : '未找到完全匹配的事故，已返回通用溯源模板。',
    causes: accident ? normalizeCauseRecords(accident) : [],
    evidence: accident ? [
      { field: '直接原因', value: accident.直接原因 || '未提供' },
      { field: '间接原因', value: accident.间接原因 || '未提供' },
      { field: '工艺设备', value: accident.工艺设备 || '未提供' }
    ] : [],
    recommendations: [
      '结合完整事故链路，复核直接原因与间接原因是否一致。',
      '复查运行阶段、设备防护与应急处置准备情况。',
      '参考相似历史事故，确认当前溯源是否遗漏系统层原因。'
    ]
  }

  try {
    const llmText = await callResponsesApi({
      systemPrompt: 'You are a chemical safety analysis assistant. Respond with JSON only.',
      userPrompt: JSON.stringify({
        task: 'trace',
        query: body.accidentName || body.accidentId || '',
        accident: accident || null,
        localTraceData: body.traceData || null,
        outputSchema: {
          summary: 'string',
          rootCauses: ['string'],
          recommendations: ['string'],
          confidenceNote: 'string'
        }
      }, null, 2)
    })

    const parsed = parseJsonLoose(llmText, null)
    if (!parsed) {
      return fallback
    }

    return {
      ...fallback,
      source: 'llm',
      summary: parsed.summary || fallback.summary,
      rootCauses: Array.isArray(parsed.rootCauses) ? parsed.rootCauses : [],
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : fallback.recommendations,
      confidenceNote: parsed.confidenceNote || ''
    }
  } catch (error) {
    return {
      ...fallback,
      error: error.message
    }
  }
}

async function createPredictAiResponse(body) {
  const accidents = filterAccidentsByKeyword(getAllAccidents(), body.keyword || '')
  const fallback = {
    source: 'fallback',
    mode: 'predict',
    query: body.keyword || '',
    sampleCount: accidents.length,
    topAccidentTypes: collectTopValues(accidents, '事故类型', 3),
    topDirectCauses: collectTopValues(accidents, '直接原因', 3),
    overview: 'Local statistics were used because no external LLM response is available.',
    recommendations: [

      'Focus on the highest frequency direct causes first.',
      'Verify whether the queried component appears in startup, shutdown, or maintenance stages.',
      'Cross-check the historical accident severity before using the prediction as a control basis.'
    ]
  }

  try {
    const llmText = await callResponsesApi({
      systemPrompt: 'You are a chemical accident prediction assistant. Respond with JSON only.',
      userPrompt: JSON.stringify({
        task: 'predict',
        keyword: body.keyword || '',
        localPrediction: body.localResult || null,
        outputSchema: {
          overview: 'string',
          riskSignals: ['string'],
          recommendations: ['string'],
          confidenceNote: 'string'
        }
      }, null, 2)
    })

    const parsed = parseJsonLoose(llmText, null)
    if (!parsed) {
      return fallback
    }

    return {
      ...fallback,
      source: 'llm',
      overview: parsed.overview || fallback.overview,
      riskSignals: Array.isArray(parsed.riskSignals) ? parsed.riskSignals : [],
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : fallback.recommendations,
      confidenceNote: parsed.confidenceNote || ''
    }
  } catch (error) {
    return {
      ...fallback,
      error: error.message
    }
  }
}

async function createSolutionAiResponse(body) {
  const accidents = filterAccidentsByKeyword(getAllAccidents(), body.keyword || '')
  const riskPoints = getAllRiskPoints().slice(0, 5)
  const fallback = {
    source: 'fallback',
    mode: 'solution',
    query: body.keyword || '',
    recommendations: [
      'Inspect the device protections and interlocks around the queried component.',
      'Review maintenance, permit-to-work, and abnormal operation procedures.',
      'Prioritize high D-score risk points for corrective action and revalidation.'
    ],
    relatedAccidents: accidents.slice(0, 3).map((item) => ({
      id: item.id,
      name: item.事故名称,
      directCause: item.直接原因,
      indirectCause: item.间接原因
    })),
    relatedRiskPoints: riskPoints.map((item) => ({
      id: item.id,
      name: item.name,
      D: item.D,
      label: item.label
    }))
  }

  try {
    const llmText = await callResponsesApi({
      systemPrompt: 'You are a chemical safety solution assistant. Respond with JSON only.',
      userPrompt: JSON.stringify({
        task: 'solution',
        keyword: body.keyword || '',
        localPrediction: body.localPrediction || null,
        relatedAccidents: fallback.relatedAccidents,
        relatedRiskPoints: fallback.relatedRiskPoints,
        outputSchema: {
          recommendations: ['string'],
          engineeringControls: ['string'],
          managementControls: ['string'],
          emergencyActions: ['string']
        }
      }, null, 2)
    })

    const parsed = parseJsonLoose(llmText, null)
    if (!parsed) {
      return fallback
    }

    return {
      ...fallback,
      source: 'llm',
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : fallback.recommendations,
      engineeringControls: Array.isArray(parsed.engineeringControls) ? parsed.engineeringControls : [],
      managementControls: Array.isArray(parsed.managementControls) ? parsed.managementControls : [],
      emergencyActions: Array.isArray(parsed.emergencyActions) ? parsed.emergencyActions : []
    }

  } catch (error) {
    return {
      ...fallback,
      error: error.message
    }
  }
}

async function createReportImportResponse(body) {
  const fileName = normalizeText(body?.fileName) || 'accident-report.pdf'
  let reportText = normalizeText(body?.reportText)
  let textSource = reportText ? 'manual-text' : 'pdf-python'
  let extractionMeta = {}

  if (!reportText && typeof body?.fileBase64 === 'string' && body.fileBase64.trim()) {
    const extracted = await runPythonService('report_extract_service.py', {
      fileBase64: body.fileBase64,
      fileName
    }, 60000)
    reportText = normalizeText(extracted?.text)
    extractionMeta = {
      pageCount: Number(extracted?.pageCount || 0),
      extractorDetails: Array.isArray(extracted?.details) ? extracted.details : []
    }
  }

  if (!reportText) {
    throw new Error('未能获取事故报告正文，请上传可复制文本的 PDF，或直接粘贴报告内容。')
  }

  let aiResult = null
  let aiStatus = 'heuristic'
  let aiError = ''

  try {
    const llmText = await callResponsesApi({
      systemPrompt: 'You extract structured chemical accident report fields. Return JSON only.',
      userPrompt: JSON.stringify({
        task: 'report_import',
        fileName,
        reportText,
        outputSchema: {
          accidentName: 'string',
          involvedUnit: 'string',
          province: 'string',
          accidentType: 'string',
          processEquip: 'string',
          directCause: 'string',
          indirectCause: 'string',
          deaths: 'number',
          injuries: 'number',
          economicLoss: 'string',
          engineeringMeasure: 'string',
          managementMeasure: 'string',
          trainingMeasure: 'string',
          emergencyMeasure: 'string',
          workshop: 'string',
          operationStage: 'string',
          chemProcess: 'string',
          unitOperation: 'string',
          processOperation: 'string'
        }
      }, null, 2)
    })

    const parsed = parseJsonLoose(llmText, null)
    if (parsed && typeof parsed === 'object') {
      aiResult = parsed
      aiStatus = 'llm'
    }
  } catch (error) {
    aiStatus = 'fallback'
    aiError = error.message
  }

  const item = buildAccidentFromReportText({
    text: reportText,
    fileName,
    aiResult
  })

  return {
    ok: true,
    item,
    source: aiStatus,
    textSource,
    textLength: reportText.length,
    preview: reportText.slice(0, 280),
    ...extractionMeta,
    aiError
  }
}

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

const AGENT_ENABLED = process.env.AGENT_ENABLED !== '0'
const agentMasterKey = process.env.S4J_MASTER_KEY || ''
const agentSecretStore = createSecretStore({ db, masterKey: agentMasterKey, env: process.env })
const agentSessionRepo = createAgentSessionRepository(db, { randomUUID, now: () => new Date().toISOString() })
const agentProviderRepo = createProviderProfileRepository(db, {
  secretStore: agentSecretStore,
  now: () => new Date().toISOString(),
  randomUUID
})

let agentFoundation = null
let legacyProviderResolver = null
if (AGENT_ENABLED) {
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
      const { retrieveSimilarCases: retrieve } = await import('./services/workbench/retrievalService.js')
      const all = getAllAccidents()
      const ref = resolveAccidentReference({ accidentId: args?.accidentId })
      return retrieve(ref?.accident || all[0] || {}, all, { limit: args?.limit || 5 })
    },
    getAnalysisJobStatus: (args, _ctx) => null,
    evaluateScenarioTrace: async (args, _ctx) => {
      const { evaluateTrace } = await import('./services/scenarioAnalysis/traceProjection.js')
      return evaluateTrace({ payload: args, accidents: getAllAccidents() })
    },
    evaluateScenarioWarning: async (args, _ctx) => {
      const { evaluateWarning } = await import('./services/scenarioAnalysis/warningPrediction.js')
      return evaluateWarning({ payload: args, accidents: getAllAccidents() })
    },
    evaluateScenarioBarrier: async (args, _ctx) => {
      const { evaluateBarrier } = await import('./services/scenarioAnalysis/barrierAssessment.js')
      return evaluateBarrier({ payload: args, accidents: getAllAccidents() })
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
    getTelemetryCapabilities: (_ctx) => ({ providers: [], simulation: true }),
    getTelemetrySnapshot: (_ctx) => ({ timestamp: new Date().toISOString(), sensors: [], simulation: true }),
    listWarningEvents: (_args, _ctx) => [],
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
        // GNN 推理服务尚未部署，降级为混合检索（BM25+SBERT+结构化特征）
        const { retrieveSimilarCases } = await import('./services/workbench/retrievalService.js')
        const all = getAllAccidents()
        const result = await retrieveSimilarCases(args?.accident || {}, all, {
          limit: args?.limit || 5,
          runPythonService
        })
        return {
          status: 'partial',
          method: result.method || 'bm25+structured',
          items: result.items || [],
          limitations: [
            'GNN 推理服务尚未部署，已降级为混合检索（BM25+SBERT+结构化特征）。',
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
      const base = await buildBaseBundle(accident)
      const datasetSignature = getDatasetSignature()
      const bundle = {
        ...base,
        meta: { ...(base.meta || {}), datasetSignature, algorithmVersion: WORKBENCH_ALGORITHM_VERSION, source: 'agent', resultStatus: 'confirmed' },
        historicalRisk: buildHistoricalRiskSummary(getAllAccidents(), {}, { datasetSignature, algorithmVersion: WORKBENCH_ALGORITHM_VERSION })
      }
      return createWorkbenchReportDocx(bundle)
    },
    dispatchWorkbench: async ({ action, target, payload }, _ctx) => {
      // 受控写操作：记录到运行事件，作为领域写入的占位（真实持久化由具体领域实现）。
      return { action, target, payload, applied: true, at: new Date().toISOString() }
    },
    specialGasAction: async ({ action, scenarioId, payload }, _ctx) => {
      return { action, scenarioId, payload, applied: true, at: new Date().toISOString() }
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
  let agentProfiles = []
  try {
    agentProfiles = agentProviderRepo.listProfiles({ includeDisabled: false })
  } catch (error) {
    // 表尚未初始化或数据库不可用时回退到空列表，Resolver 将回退到 Mock
    agentProfiles = []
  }
  const agentProviderResolverInstance = createProviderResolver({
    profiles: agentProfiles,
    secretStore: agentSecretStore,
    fetchImpl: typeof fetch !== 'undefined' ? fetch : null
  })
  // 运行时注入的 Provider 必须来自 Resolver，而非路由直接读取 base URL 或密钥。
  // 没有可用 profile 或出网策略拒绝时，回退到 Mock 以保持只读工作区可用。
  const agentProviderResolver = (_run) => {
    try {
      const { provider } = agentProviderResolverInstance.resolve({
        requiredCapabilities: [],
        egressMode: 'cloud-redacted'
      })
      return provider
    } catch (error) {
      return agentMockProvider
    }
  }
  // 暴露给旧 /api/ai/* 端点，使其优先走新 Provider 适配器
  legacyProviderResolver = agentProviderResolver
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

  agentFoundation = {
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
}
if (AGENT_ENABLED) {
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
      if (analysisWarmupTimer) clearTimeout(analysisWarmupTimer)
      pythonServiceRegistry.shutdown()
      db.close()
    }
  }
}
