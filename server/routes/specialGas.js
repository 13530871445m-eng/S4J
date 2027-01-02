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

function writeAudit(audit, req, entry) {
  if (!audit?.write) return
  audit.write({
    userId: req.auth?.user?.id || null,
    username: req.auth?.user?.username || '',
    requestId: String(req.headers?.['x-request-id'] || ''),
    ...entry
  })
}

export default function registerSpecialGas(router, { specialGasService: service, specialGasBridgeService, specialGasCopilotService, reviewArchiveStore, goldCaseLabelsPath, sourceBackedDraftsPath, service: serviceAlias, audit, sendJson, sendAttachment, readJsonBody } = {}) {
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
      // 后台任务失败会写入 run.status='failed' 并 reject promise；路由只返回 runId，必须消费该 rejection，
      // 避免 Node 未处理 Promise 拒绝导致进程退出（例如 Python 运行时缺失）。
      if (started?.promise && typeof started.promise.catch === 'function') {
        started.promise.catch(() => {})
      }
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
      writeAudit(audit, req, {
        action: 'special_gas.interlock_tradeoff.rescan',
        targetType: 'special-gas-analysis-run',
        targetId: params.id,
        outcome: 'success',
        details: {
          candidateCount: tradeoff?.candidates?.length || 0,
          recommended: tradeoff?.recommended ? `${tradeoff.recommended.voting}@${tradeoff.recommended.detectorLocation}` : null
        }
      })
      sendJson(res, 200, { tradeoff })
    } catch (error) {
      const status = error?.code === 'SPECIAL_GAS_RUN_NOT_FOUND' ? 404 : 400
      writeAudit(audit, req, {
        action: 'special_gas.interlock_tradeoff.rescan',
        targetType: 'special-gas-analysis-run',
        targetId: params.id,
        outcome: 'failed',
        details: { code: error?.code || 'SPECIAL_GAS_TRADEOFF_FAILED', message: error?.message }
      })
      sendJson(res, status, { code: error?.code || 'SPECIAL_GAS_TRADEOFF_FAILED', message: error?.message || '联锁权衡扫描失败。' })
    }
  })
  router.get('/api/domains/special-gas/copilot/status', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'workbench.read')) return
    if (!specialGasCopilotService) { sendJson(res, 503, { code: 'COPILOT_UNAVAILABLE', message: '副驾服务不可用。' }); return }
    sendJson(res, 200, await specialGasCopilotService.discover())
  })
  router.post('/api/domains/special-gas/copilot/cloud-blocked', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'system.manage')) return
    if (!specialGasCopilotService) { sendJson(res, 503, { code: 'COPILOT_UNAVAILABLE', message: '副驾服务不可用。' }); return }
    const body = await readJsonBody(req)
    const outcome = specialGasCopilotService.setCloudBlocked(body?.cloudBlocked !== false)
    writeAudit(audit, req, {
      action: 'special_gas.copilot.cloud_blocked',
      targetType: 'special-gas-copilot',
      targetId: 'cloud-blocked',
      outcome: 'success',
      details: { cloudBlocked: outcome.cloudBlocked }
    })
    sendJson(res, 200, outcome)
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
    const body = await readJsonBody(req) || {}
    try {
      const draft = specialGasCopilotService.approve(body)
      const { createHash } = await import('node:crypto')
      writeAudit(audit, req, {
        action: 'special_gas.copilot.approve',
        targetType: 'special-gas-copilot-draft',
        targetId: draft.id,
        outcome: 'success',
        details: {
          reviewer: draft.reviewer,
          runId: draft.runId,
          textHash: createHash('sha256').update(String(draft.text || '')).digest('hex'),
          textPreview: String(draft.text || '').slice(0, 200)
        }
      })
      sendJson(res, 200, { draft })
    } catch (error) {
      writeAudit(audit, req, {
        action: 'special_gas.copilot.approve',
        targetType: 'special-gas-copilot-draft',
        targetId: String(body?.draftId || ''),
        outcome: 'denied',
        details: { code: error?.code || 'COPILOT_APPROVAL_FAILED', message: error?.message }
      })
      sendJson(res, 400, { code: error?.code || 'COPILOT_APPROVAL_FAILED', message: error?.message || '副驾审批失败。' })
    }
  })
  router.post('/api/domains/special-gas/analysis-runs/:id/uncertainty', async (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'analysis.run')) return
    try {
      const uncertainty = await activeService.runUncertainty(params.id, await readJsonBody(req) || {})
      writeAudit(audit, req, {
        action: 'special_gas.uncertainty.run',
        targetType: 'special-gas-analysis-run',
        targetId: params.id,
        outcome: 'success',
        details: {
          method: uncertainty?.method || null,
          iterations: uncertainty?.iterations ?? null,
          p50: uncertainty?.p50 ?? null
        }
      })
      sendJson(res, 200, { uncertainty })
    } catch (error) {
      const status = error?.code === 'SPECIAL_GAS_RUN_NOT_FOUND' ? 404 : 400
      writeAudit(audit, req, {
        action: 'special_gas.uncertainty.run',
        targetType: 'special-gas-analysis-run',
        targetId: params.id,
        outcome: 'failed',
        details: { code: error?.code || 'SPECIAL_GAS_UNCERTAINTY_FAILED', message: error?.message }
      })
      sendJson(res, status, { code: error?.code || 'SPECIAL_GAS_UNCERTAINTY_FAILED', message: error?.message || '不确定性分析失败。' })
    }
  })
  router.post('/api/domains/special-gas/knowledge-pack/export', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'report.export')) return
    try {
      const { buildKnowledgePack } = await import('../domains/specialGas/knowledgePack.js')
      const archive = reviewArchiveStore ? reviewArchiveStore.exportSnapshot() : { gold: [], source: [], meta: [] }
      const pack = buildKnowledgePack({ archive })
      writeAudit(audit, req, {
        action: 'special_gas.knowledge_pack.export',
        targetType: 's4jpack',
        targetId: pack.sha256,
        outcome: 'success',
        details: { gold: archive.gold?.length || 0, source: archive.source?.length || 0 }
      })
      sendAttachment(res, 'S4J_knowledge.s4jpack', pack.buffer)
    } catch (error) {
      sendJson(res, 409, { code: error?.code || 'S4JPACK_EXPORT_FAILED', message: error?.message || '知识包导出失败。' })
    }
  })
  router.post('/api/domains/special-gas/knowledge-pack/import', async (req, res) => {
    if (!requirePermission(sendJson, req, res, 'data.import')) return
    try {
      // Base64-in-JSON upload of the bounded pack (8 MB uncompressed) needs headroom above the default 1 MB JSON cap.
      const body = await readJsonBody(req, 12 * 1024 * 1024)
      if (body?.confirm !== 'IMPORT_S4JPACK') {
        writeAudit(audit, req, { action: 'special_gas.knowledge_pack.import', targetType: 's4jpack', targetId: '', outcome: 'denied', details: { code: 'S4JPACK_CONFIRM_REQUIRED' } })
        sendJson(res, 400, { code: 'S4JPACK_CONFIRM_REQUIRED', message: '导入将覆盖本机知识包归档，需要 confirm = IMPORT_S4JPACK。' })
        return
      }
      const raw = body?.packBase64 ? Buffer.from(String(body.packBase64), 'base64') : null
      if (!raw) {
        writeAudit(audit, req, { action: 'special_gas.knowledge_pack.import', targetType: 's4jpack', targetId: '', outcome: 'failed', details: { code: 'S4JPACK_REQUIRED' } })
        sendJson(res, 400, { code: 'S4JPACK_REQUIRED', message: '导入需要 packBase64。' })
        return
      }
      const { readKnowledgePack, archiveFromPack, compareKnowledgePackCatalogs } = await import('../domains/specialGas/knowledgePack.js')
      const parsed = readKnowledgePack(raw)
      const archive = archiveFromPack(parsed)
      const catalogs = compareKnowledgePackCatalogs(parsed)
      if (reviewArchiveStore) {
        reviewArchiveStore.importSnapshot(archive)
        reviewArchiveStore.persistSnapshotToJson({
          goldLabelsPath: goldCaseLabelsPath,
          sourceDraftsPath: sourceBackedDraftsPath
        })
        reviewArchiveStore.markJsonMigrated()
      }
      writeAudit(audit, req, {
        action: 'special_gas.knowledge_pack.import',
        targetType: 's4jpack',
        targetId: parsed.sha256,
        outcome: 'success',
        details: { gold: archive.gold.length, source: archive.source.length, catalogsMatched: catalogs.matched }
      })
      sendJson(res, 200, {
        manifest: parsed.manifest,
        sha256: parsed.sha256,
        archiveCounts: { gold: archive.gold.length, source: archive.source.length },
        catalogs
      })
    } catch (error) {
      writeAudit(audit, req, { action: 'special_gas.knowledge_pack.import', targetType: 's4jpack', targetId: '', outcome: 'failed', details: { code: error?.code || 'S4JPACK_IMPORT_FAILED', message: error?.message } })
      sendJson(res, 400, { code: error?.code || 'S4JPACK_IMPORT_FAILED', message: error?.message || '知识包导入失败。' })
    }
  })
}
