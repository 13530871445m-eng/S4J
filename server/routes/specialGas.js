import { hasPermission } from '../auth/permissions.js'

function deny(sendJson, req, res) {
  sendJson(res, req.auth?.user ? 403 : 401, { code: req.auth?.user ? 'PERMISSION_DENIED' : 'AUTH_REQUIRED', message: req.auth?.user ? '权限不足。' : '请先登录。' })
}

function requirePermission(sendJson, req, res, permission) {
  if (hasPermission(req.auth?.user, permission)) return true
  deny(sendJson, req, res)
  return false
}

function userId(req) { return req.auth?.user?.id || null }

export default function registerSpecialGas(router, { specialGasService: service, service: serviceAlias, sendJson, sendAttachment, readJsonBody } = {}) {
  const activeService = service || serviceAlias
  if (!activeService) return

  router.get('/api/domains/special-gas/materials', (req, res) => {
    if (!requirePermission(sendJson, req, res, 'workbench.read')) return
    sendJson(res, 200, { materials: activeService.listMaterials() })
  })
  router.get('/api/domains/special-gas/equipment-templates', (req, res) => {
    if (!requirePermission(sendJson, req, res, 'workbench.read')) return
    sendJson(res, 200, { equipment: activeService.listEquipmentTemplates() })
  })
  router.get('/api/domains/special-gas/scenarios', (req, res) => {
    if (!requirePermission(sendJson, req, res, 'workbench.read')) return
    sendJson(res, 200, { scenarios: activeService.listScenarios() })
  })
  router.post('/api/domains/special-gas/scenarios', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'analysis.run')) return
    try {
      const scenario = await activeService.createScenario(await readJsonBody(req), { userId: userId(req) })
      sendJson(res, 201, { scenario })
    } catch (error) {
      sendJson(res, 400, { code: error?.code || 'SPECIAL_GAS_SCENARIO_INVALID', message: error?.message || '场景输入无效。' })
    }
  })
  router.post('/api/domains/special-gas/analysis-runs', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'analysis.run')) return
    const body = await readJsonBody(req)
    if (!body || Object.keys(body).some((key) => key !== 'scenarioId') || !String(body.scenarioId || '').trim()) {
      sendJson(res, 400, { code: 'INVALID_ANALYSIS_REQUEST', message: '分析运行只允许提交 scenarioId。' })
      return
    }
    try {
      const started = await activeService.startAnalysis(String(body.scenarioId), { userId: userId(req) })
      sendJson(res, 202, { run: { id: started.runId, status: 'running' } })
    } catch (error) {
      sendJson(res, 400, { code: error?.code || 'SPECIAL_GAS_ANALYSIS_FAILED', message: error?.message || '分析启动失败。' })
    }
  })
  router.get('/api/domains/special-gas/analysis-runs/:id/evidence', (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'workbench.read')) return
    sendJson(res, 200, { evidence: activeService.listEvidence(params.id) })
  })
  router.get('/api/domains/special-gas/analysis-runs/:id', (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'workbench.read')) return
    const run = activeService.getAnalysisRun(params.id)
    if (!run) { sendJson(res, 404, { code: 'SPECIAL_GAS_RUN_NOT_FOUND', message: '分析运行不存在。' }); return }
    sendJson(res, 200, { run })
  })
  router.post('/api/domains/special-gas/telemetry/replay', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'analysis.run')) return
    try {
      const body = await readJsonBody(req)
      sendJson(res, 200, { replay: activeService.validateTelemetryReplay(body?.samples || body) })
    } catch (error) {
      sendJson(res, 400, { code: error?.code || 'INVALID_TELEMETRY_REPLAY', message: error?.message || '遥测回放无效。' })
    }
  })
  router.post('/api/domains/special-gas/reports/docx', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'report.export')) return
    const body = await readJsonBody(req)
    if (!body || Object.keys(body).some((key) => key !== 'runId') || !String(body.runId || '').trim()) { sendJson(res, 400, { code: 'INVALID_REPORT_REQUEST', message: '报告导出只允许提交 runId。' }); return }
    try {
      const report = await activeService.createReport(String(body.runId), { userId: userId(req) })
      sendAttachment(res, report.filename, report.buffer)
    } catch (error) {
      sendJson(res, 409, { code: error?.code || 'SPECIAL_GAS_REPORT_FAILED', message: error?.message || '报告生成失败。' })
    }
  })
}
