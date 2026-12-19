import { sanitizeRecordId } from '../security/dataPaths.js'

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

export default function register(router, { sendJson, readJsonBody, getAllRiskPoints, saveRiskPoint, deleteRiskPoint, clearWorkspaceData, audit }) {
  router.get('/api/risk-points', (req, res, url) => {
    sendJson(res, 200, { items: getAllRiskPoints() })
  })

  router.post('/api/risk-points', async (req, res, url) => {
    const body = await readJsonBody(req)
    const id = sanitizeRecordId(body.id)
    if (!id) {
      sendJson(res, 400, { message: '风险点 ID 不能为空，且只能包含字母、数字和 ._:- 。' })
      return
    }
    const point = saveRiskPoint({ ...body, id })
    writeAudit(audit, req, {
      action: 'risk_point.save',
      targetType: 'risk_point',
      targetId: id,
      outcome: 'success',
      details: { name: point.name || '' }
    })
    sendJson(res, 201, { item: point })
  })

  router.put('/api/risk-points/:id', async (req, res, url, params) => {
    const id = sanitizeRecordId(params.id)
    if (!id) {
      sendJson(res, 400, { message: '风险点 ID 无效。' })
      return
    }
    const body = await readJsonBody(req)
    const point = saveRiskPoint({ ...body, id })
    writeAudit(audit, req, {
      action: 'risk_point.save',
      targetType: 'risk_point',
      targetId: id,
      outcome: 'success',
      details: { name: point.name || '' }
    })
    sendJson(res, 200, { item: point })
  })

  router.delete('/api/risk-points/:id', (req, res, url, params) => {
    const id = sanitizeRecordId(params.id)
    if (!id) {
      sendJson(res, 400, { message: '风险点 ID 无效。' })
      return
    }
    deleteRiskPoint(id)
    writeAudit(audit, req, {
      action: 'risk_point.delete',
      targetType: 'risk_point',
      targetId: id,
      outcome: 'success',
      details: {}
    })
    sendJson(res, 200, { ok: true })
  })

  router.delete('/api/workspace', (req, res, url) => {
    clearWorkspaceData()
    writeAudit(audit, req, {
      action: 'workspace.clear',
      targetType: 'workspace',
      targetId: 'default',
      outcome: 'success',
      details: {}
    })
    sendJson(res, 200, { ok: true })
  })
}
