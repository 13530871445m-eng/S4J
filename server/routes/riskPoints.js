export default function register(router, { sendJson, readJsonBody, getAllRiskPoints, saveRiskPoint, deleteRiskPoint, clearWorkspaceData }) {
  router.get('/api/risk-points', (req, res, url) => {
    sendJson(res, 200, { items: getAllRiskPoints() })
  })

  router.post('/api/risk-points', async (req, res, url) => {
    const body = await readJsonBody(req)
    if (!body.id) {
      sendJson(res, 400, { message: '风险点 ID 不能为空。' })
      return
    }
    const point = saveRiskPoint(body)
    sendJson(res, 201, { item: point })
  })

  router.put('/api/risk-points/:id', async (req, res, url, params) => {
    const body = await readJsonBody(req)
    const point = saveRiskPoint({ ...body, id: params.id })
    sendJson(res, 200, { item: point })
  })

  router.delete('/api/risk-points/:id', (req, res, url, params) => {
    deleteRiskPoint(params.id)
    sendJson(res, 200, { ok: true })
  })

  router.delete('/api/workspace', (req, res, url) => {
    clearWorkspaceData()
    sendJson(res, 200, { ok: true })
  })
}
