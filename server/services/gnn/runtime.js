import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { SECONDARY_CAUSES } from '../../../shared/config/accimapLevels.js'
import { parseEconomicLoss, toSafeNumber } from '../../../shared/utils/dataFormat.js'
import { isGnnResearchEnabled } from '../../app/config.js'
import { createPythonUtf8Env } from '../../pythonRuntime.js'
import { sanitizeRecordId } from '../../security/dataPaths.js'

const DISABLED_RESEARCH_MESSAGE = 'GNN 研究对照插件默认关闭；如需启用请设置 S4J_ENABLE_GNN_RESEARCH=1。'

function normalizePathForCompare(dirPath) {
  const resolved = path.resolve(dirPath)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

export function validateGnnRunId(runId) {
  const safeId = sanitizeRecordId(runId, { maxLength: 100 })
  if (!safeId || safeId === '.' || safeId === '..' || safeId.startsWith('.')) {
    return null
  }
  return safeId
}

export function createGnnSourceDirForbiddenError(message = '禁止使用非白名单的 GNN 源码目录。') {
  const error = new Error(message)
  error.code = 'GNN_SOURCE_DIR_FORBIDDEN'
  error.statusCode = 403
  return error
}

export function createGnnInvalidRunIdError(message = '无效的训练记录 ID。') {
  const error = new Error(message)
  error.code = 'GNN_INVALID_RUN_ID'
  error.statusCode = 400
  return error
}

export function createGnnRuntime({
  getAllAccidents,
  getPythonExecutable,
  runPythonJson,
  gnnRunsDir,
  serverDir,
  huggingfaceCacheDir,
  defaultSourceDir,
  writeJsonFile,
  readJsonFile,
  enableResearch,
  allowedSourceDirs = [],
  env = process.env
}) {
  const __dirname = serverDir
  const GNN_RUNS_DIR = path.resolve(gnnRunsDir)
  const HUGGINGFACE_CACHE_DIR = huggingfaceCacheDir
  const DEFAULT_GNN_SOURCE_DIR = path.resolve(defaultSourceDir)
  const activeGnnJobs = new Map()
  const SECONDARY_CAUSE_MAP = new Map(SECONDARY_CAUSES.map((cause) => [cause.num, cause]))

  const allowedSourceSet = new Set(
    [DEFAULT_GNN_SOURCE_DIR, ...(Array.isArray(allowedSourceDirs) ? allowedSourceDirs : [])]
      .filter(Boolean)
      .map((dir) => normalizePathForCompare(dir))
  )

  function isEnabled() {
    if (typeof enableResearch === 'boolean') return enableResearch
    return isGnnResearchEnabled(env)
  }

  function disabledPayload(extra = {}) {
    return {
      status: 'disabled-research-plugin',
      enabled: false,
      available: false,
      method: 'accimap-cause-overlap',
      fallbackMethod: 'accimap-cause-overlap',
      message: DISABLED_RESEARCH_MESSAGE,
      limitations: [DISABLED_RESEARCH_MESSAGE],
      ...extra
    }
  }

  function resolveAllowedSourceDir(requestedSourceDir) {
    if (requestedSourceDir == null || String(requestedSourceDir).trim() === '') {
      return DEFAULT_GNN_SOURCE_DIR
    }
    const candidate = path.resolve(String(requestedSourceDir).trim())
    if (!allowedSourceSet.has(normalizePathForCompare(candidate))) {
      throw createGnnSourceDirForbiddenError()
    }
    return candidate
  }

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

  function createRunId(prefix) {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  }

  async function checkGnnDependencies() {
    if (!isEnabled()) {
      return disabledPayload({ modules: {}, missing: ['gnn-research-disabled'] })
    }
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
    const safeId = validateGnnRunId(runId)
    if (!safeId) {
      throw createGnnInvalidRunIdError()
    }
    const candidate = path.resolve(GNN_RUNS_DIR, safeId)
    const rootWithSep = GNN_RUNS_DIR.endsWith(path.sep) ? GNN_RUNS_DIR : `${GNN_RUNS_DIR}${path.sep}`
    if (!normalizePathForCompare(candidate).startsWith(normalizePathForCompare(rootWithSep))) {
      throw createGnnInvalidRunIdError()
    }
    return candidate
  }

  function writeRunStatus(runId, payload) {
    const runDir = getRunDir(runId)
    if (!existsSync(runDir)) {
      mkdirSync(runDir, { recursive: true })
    }
    writeJsonFile(path.join(runDir, 'status.json'), payload)
  }

  function readRunStatus(runId) {
    const safeId = validateGnnRunId(runId)
    if (!safeId) {
      throw createGnnInvalidRunIdError()
    }
    return readJsonFile(path.join(getRunDir(safeId), 'status.json'), null)
  }

  function listGnnRuns() {
    if (!existsSync(GNN_RUNS_DIR)) return []
    return readdirSync(GNN_RUNS_DIR, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && Boolean(validateGnnRunId(entry.name)))
      .map((entry) => readRunStatus(entry.name))
      .filter(Boolean)
      .sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')))
  }

  async function startGnnTraining(options = {}) {
    const safeSourceDir = resolveAllowedSourceDir(options.sourceDir)
    if (!isEnabled()) {
      return disabledPayload({ sourceDir: safeSourceDir })
    }
    const exportPayload = buildGnnExportPayload()
    const dependencyStatus = await checkGnnDependencies()
    const runId = createRunId('gnn')
    const runDir = getRunDir(runId)
    mkdirSync(runDir, { recursive: true })

    const statusBase = {
      runId,
      startedAt: new Date().toISOString(),
      pythonExecutable: getPythonExecutable(),
      sourceDir: safeSourceDir,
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
        '--source-dir', safeSourceDir,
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

  function findLatestGnnCheckpoint() {
    if (!existsSync(GNN_RUNS_DIR)) return null
    const runs = listGnnRuns()
    for (const run of runs) {
      if (run?.status !== 'completed') continue
      if (!validateGnnRunId(run.runId)) continue
      const modelPath = path.join(getRunDir(run.runId), 'model.pt')
      if (existsSync(modelPath)) {
        return { runId: run.runId, modelPath, finishedAt: run.finishedAt || run.startedAt || '' }
      }
    }
    return null
  }

  function inspectGnnInference(sourceDir = DEFAULT_GNN_SOURCE_DIR) {
    const resolvedSource = resolveAllowedSourceDir(sourceDir)
    if (!isEnabled()) {
      return disabledPayload({
        missing: ['gnn-research-disabled'],
        sourceDir: resolvedSource,
        checkpoint: null
      })
    }
    const checkpoint = findLatestGnnCheckpoint()
    const missing = []
    if (!existsSync(resolvedSource)) missing.push('gnn-source-dir')
    if (!checkpoint) missing.push('trained-model')
    return {
      status: missing.length === 0 ? 'ready' : 'unavailable',
      enabled: true,
      available: missing.length === 0,
      missing,
      sourceDir: resolvedSource,
      checkpoint,
      method: missing.length === 0 ? 'gnn-node-score-cosine' : 'accimap-cause-overlap',
      fallbackMethod: 'accimap-cause-overlap',
      limitations: missing.length
        ? ['本机没有可用的已训练 GNN 模型或源码目录，相似检索保持 AcciMap 原因重叠，不是已部署的 GNN 推理。']
        : ['已检测到本机训练模型和源码目录。推理结果仍属研究状态，未完成冻结验证。']
    }
  }

  function runPythonScript(scriptPath, args) {
    return new Promise((resolve, reject) => {
      const child = spawn(getPythonExecutable(), [scriptPath, ...args], {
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
      child.stdout.on('data', (chunk) => { stdout += chunk.toString() })
      child.stderr.on('data', (chunk) => { stderr += chunk.toString() })
      child.on('error', reject)
      child.on('close', (code) => resolve({ code, stdout, stderr }))
    })
  }

  async function runGnnInference({ accident, accidents = [], limit = 5, sourceDir } = {}) {
    const safeSourceDir = resolveAllowedSourceDir(sourceDir)
    if (!isEnabled()) {
      return disabledPayload({ sourceDir: safeSourceDir })
    }
    const inspection = inspectGnnInference(safeSourceDir)
    if (!inspection.available) {
      return { status: 'unavailable', ...inspection }
    }
    const graphs = buildGnnGraphs(accidents)
    const queryGraph = buildGnnGraphs([accident])[0]
    const workDir = getRunDir(`infer_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`)
    mkdirSync(workDir, { recursive: true })
    const inputFile = path.join(workDir, 'input.json')
    const outputFile = path.join(workDir, 'result.json')
    writeJsonFile(inputFile, { queryGraph, graphs, limit })
    const scriptPath = path.join(__dirname, 'gnn_infer_bridge.py')
    const outcome = await runPythonScript(scriptPath, [
      '--input', inputFile,
      '--output', outputFile,
      '--source-dir', inspection.sourceDir,
      '--model', inspection.checkpoint.modelPath
    ])
    const result = readJsonFile(outputFile, null)
    if (!result || result.status !== 'ok') {
      return {
        status: result?.status || 'failed',
        ...inspection,
        message: result?.message || outcome.stderr || outcome.stdout || 'GNN 推理失败。'
      }
    }
    return {
      ...result,
      runId: inspection.checkpoint.runId,
      sourceDir: inspection.sourceDir
    }
  }

  function shutdown() {
    for (const [runId, child] of activeGnnJobs.entries()) {
      try { child.kill('SIGKILL') } catch { /* already exited */ }
      activeGnnJobs.delete(runId)
    }
  }

  return {
    isEnabled,
    validateRunId: validateGnnRunId,
    resolveAllowedSourceDir,
    calculateSeverityScore,
    normalizeCauseRecords,
    buildGnnExportPayload,
    startGnnTraining,
    listGnnRuns,
    readRunStatus,
    checkGnnDependencies,
    inspectGnnInference,
    runGnnInference,
    shutdown
  }
}
