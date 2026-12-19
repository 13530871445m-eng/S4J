import { buildCurationQueue } from '../services/workbench/curationQueue.js'
import { sanitizeRecordId } from '../security/dataPaths.js'

function withAccidentId(sendJson, handler) {
  return (req, res, url, params) => {
    const id = sanitizeRecordId(params.id)
    if (!id) {
      sendJson(res, 400, { message: '事故 ID 无效。' })
      return
    }
    return handler(req, res, url, { ...params, id })
  }
}

const EDITABLE_FIELDS = [
  '时间', '年', '月', '日', '事故名称', '涉事单位', '省份', '事故类型', '化工工艺',
  '是否为危险化学品', '事故等级', '死亡人数', '受伤人数', '经济损失', '单元操作',
  '工艺设备', '工艺操作', '运营阶段', '行业', '直接原因', '间接原因', '网址',
  '风险点编码', '风险点类型', '作业活动分类', '所在车间', '所在班组',
  '事故发生可能性L', '暴露频率E', '后果严重性C', '工程技术措施', '管理措施',
  '培训教育措施', '个体防护措施', '应急处置措施', '车间级责任人', '班组级责任人',
  'accimapCauses'
]

function requestId(req) {
  return String(req.headers?.['x-request-id'] || '')
}

function writeAudit(audit, req, entry) {
  if (!audit?.write) return
  audit.write({
    userId: req.auth?.user?.id || null,
    username: req.auth?.user?.username || '',
    requestId: requestId(req),
    ...entry
  })
}

function pickEditableFields(body = {}) {
  const patch = {}
  for (const field of EDITABLE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, field)) patch[field] = body[field]
  }
  if (Array.isArray(body.accimapCauses)) {
    patch.accimapCauses = body.accimapCauses
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value >= 1 && value <= 30)
  }
  return patch
}

export default function register(router, {
  sendJson,
  sendAttachment,
  readJsonBody,
  getAllAccidents,
  getAccidentById,
  updateAccident,
  deleteAccident,
  saveAccidents,
  clearWorkspaceData,
  scheduleAnalysisWarmup,
  accidentCuration,
  createInvestigationReport,
  createInvestigationReportDocx,
  createInvestigationReportPdf,
  audit
}) {
  router.get('/api/accidents', (req, res, url) => {
    sendJson(res, 200, { items: getAllAccidents() })
  })

  router.get('/api/accidents/curation-queue', (req, res) => {
    sendJson(res, 200, buildCurationQueue(getAllAccidents()))
  })

  router.post('/api/accidents/import', async (req, res, url) => {
    const body = await readJsonBody(req)
    const items = Array.isArray(body.items) ? body.items : []
    if (items.length === 0) {
      sendJson(res, 400, { message: '未提供事故数据。' })
      return
    }
    const saveResult = saveAccidents(items, body.sourceName || 'manual-import')
    if (saveResult.changed && typeof scheduleAnalysisWarmup === 'function') {
      scheduleAnalysisWarmup(`import:${body.sourceName || 'manual-import'}`)
    }
    writeAudit(audit, req, {
      action: 'accident.import',
      targetType: 'accident',
      targetId: body.sourceName || 'manual-import',
      outcome: 'success',
      details: { count: items.length, changed: saveResult.changed }
    })
    sendJson(res, 200, { ok: true, count: items.length, ...saveResult })
  })

  router.delete('/api/accidents', (req, res, url) => {
    if (clearWorkspaceData) clearWorkspaceData()
    writeAudit(audit, req, {
      action: 'accident.clear',
      targetType: 'workspace',
      targetId: 'accidents',
      outcome: 'success',
      details: {}
    })
    sendJson(res, 200, { ok: true })
  })

  router.get('/api/accidents/:id', withAccidentId(sendJson, (req, res, url, params) => {
    const accident = typeof getAccidentById === 'function' ? getAccidentById(params.id) : null
    if (!accident) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    sendJson(res, 200, {
      item: accident,
      measures: accidentCuration?.listMeasures(params.id) || [],
      sessions: accidentCuration?.listSessions(params.id) || [],
      fiveWhy: accidentCuration?.getFiveWhy(params.id) || { steps: [] }
    })
  }))

  router.put('/api/accidents/:id', withAccidentId(sendJson, async (req, res, url, params) => {
    if (typeof updateAccident !== 'function') {
      sendJson(res, 503, { message: '事故更新服务不可用。' })
      return
    }
    const body = await readJsonBody(req)
    const patch = pickEditableFields(body)
    if (Object.keys(patch).length === 0) {
      sendJson(res, 400, { message: '未提供可更新字段。' })
      return
    }
    const item = updateAccident(params.id, patch)
    if (!item) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    if (typeof scheduleAnalysisWarmup === 'function') {
      scheduleAnalysisWarmup(`edit:${params.id}`)
    }
    writeAudit(audit, req, {
      action: 'accident.update',
      targetType: 'accident',
      targetId: params.id,
      outcome: 'success',
      details: { fields: Object.keys(patch) }
    })
    sendJson(res, 200, { item })
  }))

  router.delete('/api/accidents/:id', withAccidentId(sendJson, (req, res, url, params) => {
    if (typeof deleteAccident !== 'function') {
      sendJson(res, 503, { message: '事故删除服务不可用。' })
      return
    }
    const removed = deleteAccident(params.id)
    if (!removed) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    accidentCuration?.deleteAccidentArtifacts(params.id)
    writeAudit(audit, req, {
      action: 'accident.delete',
      targetType: 'accident',
      targetId: params.id,
      outcome: 'success',
      details: {}
    })
    sendJson(res, 200, { ok: true })
  }))

  router.get('/api/accidents/:id/measures', withAccidentId(sendJson, (req, res, url, params) => {
    if (!getAccidentById?.(params.id)) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    sendJson(res, 200, { items: accidentCuration?.listMeasures(params.id) || [] })
  }))

  router.post('/api/accidents/:id/measures', withAccidentId(sendJson, async (req, res, url, params) => {
    if (!getAccidentById?.(params.id)) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    try {
      const body = await readJsonBody(req)
      const item = accidentCuration.saveMeasure(params.id, body)
      writeAudit(audit, req, {
        action: 'accident.measure.save',
        targetType: 'accident_measure',
        targetId: item.id,
        outcome: 'success',
        details: { accidentId: params.id, status: item.status }
      })
      sendJson(res, 200, { item })
    } catch (error) {
      sendJson(res, 400, { message: error.message || '整改措施保存失败。' })
    }
  }))

  router.put('/api/accidents/:id/measures/:measureId', withAccidentId(sendJson, async (req, res, url, params) => {
    if (!getAccidentById?.(params.id)) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    try {
      const body = await readJsonBody(req)
      const item = accidentCuration.saveMeasure(params.id, { ...body, id: params.measureId })
      writeAudit(audit, req, {
        action: 'accident.measure.save',
        targetType: 'accident_measure',
        targetId: item.id,
        outcome: 'success',
        details: { accidentId: params.id, status: item.status }
      })
      sendJson(res, 200, { item })
    } catch (error) {
      sendJson(res, 400, { message: error.message || '整改措施保存失败。' })
    }
  }))

  router.get('/api/accidents/:id/sessions', withAccidentId(sendJson, (req, res, url, params) => {
    if (!getAccidentById?.(params.id)) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    sendJson(res, 200, { items: accidentCuration?.listSessions(params.id) || [] })
  }))

  router.post('/api/accidents/:id/sessions', withAccidentId(sendJson, async (req, res, url, params) => {
    if (!getAccidentById?.(params.id)) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    const body = await readJsonBody(req)
    const item = accidentCuration.saveSession(params.id, {
      ...body,
      createdBy: req.auth?.user?.username || ''
    })
    writeAudit(audit, req, {
      action: 'accident.session.save',
      targetType: 'analysis_session',
      targetId: item.id,
      outcome: 'success',
      details: { accidentId: params.id, method: item.method }
    })
    sendJson(res, 200, { item })
  }))

  router.get('/api/accidents/:id/five-why', withAccidentId(sendJson, (req, res, url, params) => {
    if (!getAccidentById?.(params.id)) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    sendJson(res, 200, accidentCuration?.getFiveWhy(params.id) || { steps: [] })
  }))

  router.put('/api/accidents/:id/five-why', withAccidentId(sendJson, async (req, res, url, params) => {
    if (!getAccidentById?.(params.id)) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    const body = await readJsonBody(req)
    const item = accidentCuration.saveFiveWhy(params.id, body.steps)
    writeAudit(audit, req, {
      action: 'accident.five_why.save',
      targetType: 'accident',
      targetId: params.id,
      outcome: 'success',
      details: { steps: item.steps.length }
    })
    sendJson(res, 200, item)
  }))

  router.post('/api/accidents/:id/investigation-report', withAccidentId(sendJson, async (req, res, url, params) => {
    const accident = getAccidentById?.(params.id)
    if (!accident) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    if (typeof sendAttachment !== 'function') {
      sendJson(res, 503, { message: '调查报告导出服务不可用。' })
      return
    }
    const body = await readJsonBody(req)
    const format = String(body?.format || url.searchParams.get('format') || 'docx').trim().toLowerCase()
    if (format !== 'docx' && format !== 'pdf') {
      sendJson(res, 400, { message: '调查报告仅支持 docx 或 pdf。' })
      return
    }
    const payload = {
      accident,
      measures: accidentCuration?.listMeasures(params.id) || [],
      fiveWhy: accidentCuration?.getFiveWhy(params.id) || { steps: [] },
      sessions: accidentCuration?.listSessions(params.id) || []
    }
    let buffer
    try {
      if (typeof createInvestigationReport === 'function') {
        buffer = await createInvestigationReport(payload, format)
      } else if (format === 'pdf') {
        if (typeof createInvestigationReportPdf !== 'function') {
          sendJson(res, 503, { message: '调查报告 PDF 导出服务不可用。' })
          return
        }
        buffer = await createInvestigationReportPdf(payload)
      } else {
        if (typeof createInvestigationReportDocx !== 'function') {
          sendJson(res, 503, { message: '调查报告导出服务不可用。' })
          return
        }
        buffer = await createInvestigationReportDocx(payload)
      }
    } catch (error) {
      sendJson(res, 503, { message: error.message || '调查报告导出失败。' })
      return
    }
    writeAudit(audit, req, {
      action: 'accident.report.investigation',
      targetType: 'accident',
      targetId: params.id,
      outcome: 'success',
      details: { format }
    })
    sendAttachment(res, `S4J_事故调查分析报告_${params.id}.${format}`, buffer)
  }))
}
