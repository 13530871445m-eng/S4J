import path from 'node:path'
import { isGnnResearchEnabled as defaultIsGnnResearchEnabled } from '../app/config.js'
import { validateGnnRunId } from '../services/gnn/runtime.js'

const DISABLED_RESEARCH_RESPONSE = Object.freeze({
  status: 'disabled-research-plugin',
  enabled: false,
  available: false,
  method: 'accimap-cause-overlap',
  fallbackMethod: 'accimap-cause-overlap',
  message: 'GNN 研究对照插件默认关闭；如需启用请设置 S4J_ENABLE_GNN_RESEARCH=1。'
})

function isAllowedSourceDir(requested, defaultSourceDir) {
  if (requested == null || String(requested).trim() === '') return true
  if (!defaultSourceDir) return false
  const left = path.resolve(String(requested).trim())
  const right = path.resolve(String(defaultSourceDir).trim())
  if (process.platform === 'win32') return left.toLowerCase() === right.toLowerCase()
  return left === right
}

export default function register(router, {
  sendJson,
  readJsonBody,
  buildGnnExportPayload,
  startGnnTraining,
  listGnnRuns,
  readRunStatus,
  getPythonExecutable,
  checkGnnDependencies,
  inspectGnnInference,
  runGnnInference,
  resolveAccidentReference,
  isGnnResearchEnabled,
  DEFAULT_GNN_SOURCE_DIR
}) {
  const researchEnabled = () => (
    typeof isGnnResearchEnabled === 'function'
      ? Boolean(isGnnResearchEnabled())
      : defaultIsGnnResearchEnabled(process.env)
  )

  router.get('/api/gnn/export', (_req, res) => {
    if (!researchEnabled()) {
      sendJson(res, 503, DISABLED_RESEARCH_RESPONSE)
      return
    }
    sendJson(res, 200, buildGnnExportPayload())
  })

  router.get('/api/gnn/dependencies', async (_req, res) => {
    if (!researchEnabled()) {
      sendJson(res, 200, {
        ...DISABLED_RESEARCH_RESPONSE,
        modules: {},
        missing: ['gnn-research-disabled'],
        inference: DISABLED_RESEARCH_RESPONSE
      })
      return
    }
    sendJson(res, 200, {
      pythonExecutable: getPythonExecutable(),
      sourceDir: DEFAULT_GNN_SOURCE_DIR,
      inference: typeof inspectGnnInference === 'function' ? inspectGnnInference() : { available: false, missing: ['trained-model'] },
      ...(await checkGnnDependencies())
    })
  })

  router.get('/api/gnn/inference/status', (_req, res) => {
    if (!researchEnabled()) {
      sendJson(res, 200, {
        ...DISABLED_RESEARCH_RESPONSE,
        missing: ['gnn-research-disabled']
      })
      return
    }
    sendJson(res, 200, typeof inspectGnnInference === 'function'
      ? inspectGnnInference()
      : { available: false, missing: ['trained-model'], method: 'accimap-cause-overlap' })
  })

  router.post('/api/gnn/infer', async (req, res) => {
    const body = await readJsonBody(req)
    if (body?.sourceDir !== undefined && !isAllowedSourceDir(body.sourceDir, DEFAULT_GNN_SOURCE_DIR)) {
      sendJson(res, 403, { code: 'GNN_SOURCE_DIR_FORBIDDEN', message: '禁止使用非白名单的 GNN 源码目录。' })
      return
    }
    if (!researchEnabled()) {
      sendJson(res, 503, DISABLED_RESEARCH_RESPONSE)
      return
    }
    if (typeof runGnnInference !== 'function' || typeof resolveAccidentReference !== 'function') {
      sendJson(res, 503, { status: 'unavailable', message: 'GNN 推理服务不可用。' })
      return
    }
    const { accident, accidents } = resolveAccidentReference(body)
    if (!accident) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    try {
      const result = await runGnnInference({
        accident,
        accidents,
        limit: Number(body.limit) > 0 ? Number(body.limit) : 5,
        sourceDir: body.sourceDir
      })
      sendJson(res, result.status === 'ok' ? 200 : 503, result)
    } catch (error) {
      if (error?.code === 'GNN_SOURCE_DIR_FORBIDDEN') {
        sendJson(res, 403, { code: error.code, message: error.message })
        return
      }
      throw error
    }
  })

  router.post('/api/gnn/train', async (req, res) => {
    const body = await readJsonBody(req)
    if (body?.sourceDir !== undefined && !isAllowedSourceDir(body.sourceDir, DEFAULT_GNN_SOURCE_DIR)) {
      sendJson(res, 403, { code: 'GNN_SOURCE_DIR_FORBIDDEN', message: '禁止使用非白名单的 GNN 源码目录。' })
      return
    }
    if (!researchEnabled()) {
      sendJson(res, 503, DISABLED_RESEARCH_RESPONSE)
      return
    }
    try {
      const status = await startGnnTraining({
        syntheticCount: body?.syntheticCount,
        sourceDir: body?.sourceDir
      })
      sendJson(res, status?.status === 'disabled-research-plugin' ? 503 : 200, status)
    } catch (error) {
      if (error?.code === 'GNN_SOURCE_DIR_FORBIDDEN') {
        sendJson(res, 403, { code: error.code, message: error.message })
        return
      }
      throw error
    }
  })

  router.get('/api/gnn/runs', (_req, res) => {
    if (!researchEnabled()) {
      sendJson(res, 200, { ...DISABLED_RESEARCH_RESPONSE, items: [] })
      return
    }
    sendJson(res, 200, { items: listGnnRuns() })
  })

  router.get('/api/gnn/train/:runId', async (_req, res, _url, params) => {
    const safeRunId = validateGnnRunId(params.runId)
    if (!safeRunId) {
      sendJson(res, 400, { code: 'GNN_INVALID_RUN_ID', message: '无效的训练记录 ID。' })
      return
    }
    if (!researchEnabled()) {
      sendJson(res, 503, DISABLED_RESEARCH_RESPONSE)
      return
    }
    try {
      const status = readRunStatus(safeRunId)
      if (!status) {
        sendJson(res, 404, { message: '未找到对应的训练记录。' })
        return
      }
      sendJson(res, 200, status)
    } catch (error) {
      if (error?.code === 'GNN_INVALID_RUN_ID') {
        sendJson(res, 400, { code: error.code, message: error.message })
        return
      }
      throw error
    }
  })
}
