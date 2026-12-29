import { hasPermission } from '../auth/permissions.js'

function deny(sendJson, req, res) {
  sendJson(res, req.auth?.user ? 403 : 401, { code: req.auth?.user ? 'PERMISSION_DENIED' : 'AUTH_REQUIRED', message: req.auth?.user ? '权限不足。' : '请先登录。' })
}

function requirePermission(sendJson, req, res, permission) {
  if (hasPermission(req.auth?.user, permission)) return true
  deny(sendJson, req, res)
  return false
}

function writeAudit(audit, req, entry) {
  if (!audit?.write) return
  audit.write({
    userId: req.auth?.user?.id || null,
    username: req.auth?.user?.username || '',
    requestId: String(req.headers?.['x-request-id'] || ''),
    ...entry
  })
}

export default function registerMeasures(router, { specialGasBridgeService, sendJson, readJsonBody, audit } = {}) {
  if (!specialGasBridgeService) return

  router.get('/api/measures', (req, res, url) => {
    if (!requirePermission(sendJson, req, res, 'workbench.read')) return
    const filters = {
      domain: url.searchParams.get('domain') || undefined,
      status: url.searchParams.get('status') || undefined,
      runId: url.searchParams.get('runId') || undefined,
      accidentId: url.searchParams.get('accidentId') || undefined
    }
    sendJson(res, 200, specialGasBridgeService.listMeasures(filters))
  })

  router.put('/api/measures/:id', async (req, res, _url, params) => {
    if (!requirePermission(sendJson, req, res, 'data.edit')) return
    try {
      const body = await readJsonBody(req)
      const item = specialGasBridgeService.updateMeasure(params.id, body || {})
      writeAudit(audit, req, {
        action: 'measure.update',
        targetType: 'accident_measure',
        targetId: item.id,
        outcome: 'success',
        details: { status: item.status, sourceDomain: item.sourceDomain }
      })
      sendJson(res, 200, { item })
    } catch (error) {
      const status = error?.code === 'MEASURE_NOT_FOUND' ? 404 : 400
      sendJson(res, status, { code: error?.code || 'INVALID_MEASURE', message: error?.message || '整改措施更新失败。' })
    }
  })
}
