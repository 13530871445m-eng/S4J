import { hasPermission } from '../auth/permissions.js'
import { assertReportDocxRequest } from '../../shared/domain/specialGas/bridgeContract.js'

function deny(sendJson, req, res) {
  sendJson(res, req.auth?.user ? 403 : 401, { code: req.auth?.user ? 'PERMISSION_DENIED' : 'AUTH_REQUIRED', message: req.auth?.user ? '权限不足。' : '请先登录。' })
}

function requirePermission(sendJson, req, res, permission) {
  if (hasPermission(req.auth?.user, permission)) return true
  deny(sendJson, req, res)
  return false
}

function userId(req) { return req.auth?.user?.id || null }

export default function registerSpecialGas(router, { specialGasService: service, specialGasBridgeService, specialGasCopilotService, reviewArchiveStore, goldCaseLabelsPath, sourceBackedDraftsPath, service: serviceAlias, sendJson, sendAttachment, readJsonBody } = {}) {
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
  router.post('/api/domains/special-gas/analysis-runs/:id/promote-risk-point', async (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'data.import')) return
    if (!specialGasBridgeService) { sendJson(res, 503, { code: 'BRIDGE_UNAVAILABLE', message: '桥接服务不可用。' }); return }
    try {
      const result = await specialGasBridgeService.promoteRiskPoint(params.id, await readJsonBody(req), { userId: userId(req) })
      sendJson(res, result.created ? 201 : 200, result)
    } catch (error) {
      const status = error?.code === 'SPECIAL_GAS_RUN_NOT_FOUND' || error?.code === 'FINDING_NOT_FOUND' ? 404 : 400
      sendJson(res, status, { code: error?.code || 'PROMOTE_RISK_POINT_FAILED', message: error?.message || '转入风险点失败。' })
    }
  })
  router.post('/api/domains/special-gas/analysis-runs/:id/promote-measure', async (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'data.edit')) return
    if (!specialGasBridgeService) { sendJson(res, 503, { code: 'BRIDGE_UNAVAILABLE', message: '桥接服务不可用。' }); return }
    try {
      const result = await specialGasBridgeService.promoteMeasure(params.id, await readJsonBody(req), { userId: userId(req) })
      sendJson(res, result.created ? 201 : 200, result)
    } catch (error) {
      const status = error?.code === 'SPECIAL_GAS_RUN_NOT_FOUND' || error?.code === 'FINDING_NOT_FOUND' ? 404 : 400
      sendJson(res, status, { code: error?.code || 'PROMOTE_MEASURE_FAILED', message: error?.message || '转入整改项失败。' })
    }
  })
  router.get('/api/domains/special-gas/analysis-runs/:id/related-cases', async (req, res, url, params) => {
    if (!requirePermission(sendJson, req, res, 'workbench.read')) return
    if (!specialGasBridgeService) { sendJson(res, 503, { code: 'BRIDGE_UNAVAILABLE', message: '桥接服务不可用。' }); return }
    try {
      const related = await specialGasBridgeService.listRelatedCases(params.id, { limit: url.searchParams.get('limit') })
      sendJson(res, 200, related)
    } catch (error) {
      const status = error?.code === 'SPECIAL_GAS_RUN_NOT_FOUND' ? 404 : 400
      sendJson(res, status, { code: error?.code || 'RELATED_CASES_FAILED', message: error?.message || '相似案例检索失败。' })
    }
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
    let request
    try {
      request = assertReportDocxRequest(body)
    } catch (error) {
      sendJson(res, 400, { code: 'INVALID_REPORT_REQUEST', message: error?.message || '报告导出只允许提交 runId、compareRunId 与 sections。' })
      return
    }
    try {
      const report = await activeService.createReport(request.runId, { userId: userId(req), compareRunId: request.compareRunId, sections: request.sections, format: 'docx' })
      sendAttachment(res, report.filename, report.buffer)
    } catch (error) {
      sendJson(res, 409, { code: error?.code || 'SPECIAL_GAS_REPORT_FAILED', message: error?.message || '报告生成失败。' })
    }
  })
  router.post('/api/domains/special-gas/reports/pdf', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'report.export')) return
    const body = await readJsonBody(req)
    let request
    try {
      request = assertReportDocxRequest(body)
    } catch (error) {
      sendJson(res, 400, { code: 'INVALID_REPORT_REQUEST', message: error?.message || '报告导出只允许提交 runId、compareRunId 与 sections。' })
      return
    }
    try {
      const report = await activeService.createReport(request.runId, { userId: userId(req), compareRunId: request.compareRunId, sections: request.sections, format: 'pdf' })
      sendAttachment(res, report.filename, report.buffer)
    } catch (error) {
      sendJson(res, 409, { code: error?.code || 'SPECIAL_GAS_REPORT_FAILED', message: error?.message || '报告生成失败。' })
    }
  })
  router.post('/api/domains/special-gas/analysis-runs/:id/tradeoff', async (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'analysis.run')) return
    try {
      const tradeoff = await activeService.runTradeoff(params.id, await readJsonBody(req) || {})
      sendJson(res, 200, { tradeoff })
    } catch (error) {
      const status = error?.code === 'SPECIAL_GAS_RUN_NOT_FOUND' ? 404 : 400
      sendJson(res, status, { code: error?.code || 'SPECIAL_GAS_TRADEOFF_FAILED', message: error?.message || '联锁权衡扫描失败。' })
    }
  })
  router.get('/api/domains/special-gas/copilot/status', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'workbench.read')) return
    if (!specialGasCopilotService) { sendJson(res, 503, { code: 'COPILOT_UNAVAILABLE', message: '副驾服务不可用。' }); return }
    sendJson(res, 200, await specialGasCopilotService.discover())
  })
  router.post('/api/domains/special-gas/copilot/cloud-blocked', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'analysis.run')) return
    if (!specialGasCopilotService) { sendJson(res, 503, { code: 'COPILOT_UNAVAILABLE', message: '副驾服务不可用。' }); return }
    const body = await readJsonBody(req)
    sendJson(res, 200, specialGasCopilotService.setCloudBlocked(body?.cloudBlocked !== false))
  })
  router.post('/api/domains/special-gas/copilot/chat', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'analysis.run')) return
    if (!specialGasCopilotService) { sendJson(res, 503, { code: 'COPILOT_UNAVAILABLE', message: '副驾服务不可用。' }); return }
    try {
      sendJson(res, 200, { draft: await specialGasCopilotService.chat(await readJsonBody(req) || {}) })
    } catch (error) {
      sendJson(res, 409, { code: error?.code || 'COPILOT_CHAT_FAILED', message: error?.message || '副驾调用失败。' })
    }
  })
  router.post('/api/domains/special-gas/copilot/approve', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'data.edit')) return
    if (!specialGasCopilotService) { sendJson(res, 503, { code: 'COPILOT_UNAVAILABLE', message: '副驾服务不可用。' }); return }
    try {
      sendJson(res, 200, { draft: specialGasCopilotService.approve(await readJsonBody(req) || {}) })
    } catch (error) {
      sendJson(res, 400, { code: error?.code || 'COPILOT_APPROVAL_FAILED', message: error?.message || '副驾审批失败。' })
    }
  })
  router.post('/api/domains/special-gas/knowledge-pack/export', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'report.export')) return
    try {
      const { buildKnowledgePack } = await import('../domains/specialGas/knowledgePack.js')
      const archive = reviewArchiveStore ? reviewArchiveStore.exportSnapshot() : { gold: [], source: [], meta: [] }
      const pack = buildKnowledgePack({ archive })
      sendAttachment(res, 'S4J_knowledge.s4jpack', pack.buffer)
    } catch (error) {
      sendJson(res, 409, { code: error?.code || 'S4JPACK_EXPORT_FAILED', message: error?.message || '知识包导出失败。' })
    }
  })
  router.post('/api/domains/special-gas/knowledge-pack/import', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'data.import')) return
    try {
      const body = await readJsonBody(req)
      const raw = body?.packBase64 ? Buffer.from(String(body.packBase64), 'base64') : null
      if (!raw) { sendJson(res, 400, { code: 'S4JPACK_REQUIRED', message: '导入需要 packBase64。' }); return }
      const { readKnowledgePack, archiveFromPack } = await import('../domains/specialGas/knowledgePack.js')
      const parsed = readKnowledgePack(raw)
      const archive = archiveFromPack(parsed)
      if (reviewArchiveStore) {
        reviewArchiveStore.importSnapshot(archive)
        reviewArchiveStore.persistSnapshotToJson({
          goldLabelsPath: goldCaseLabelsPath,
          sourceDraftsPath: sourceBackedDraftsPath
        })
        reviewArchiveStore.markJsonMigrated()
      }
      sendJson(res, 200, { manifest: parsed.manifest, sha256: parsed.sha256, archiveCounts: { gold: archive.gold.length, source: archive.source.length } })
    } catch (error) {
      sendJson(res, 400, { code: error?.code || 'S4JPACK_IMPORT_FAILED', message: error?.message || '知识包导入失败。' })
    }
  })
}
