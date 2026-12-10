export default function register(router, {
  sendJson,
  readJsonBody,
  getAllAccidents,
  saveAccidents,
  clearWorkspaceData,
  scheduleAnalysisWarmup
}) {
  router.get('/api/accidents', (req, res, url) => {
    sendJson(res, 200, { items: getAllAccidents() })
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
    sendJson(res, 200, { ok: true, count: items.length, ...saveResult })
  })

  router.delete('/api/accidents', (req, res, url) => {
    if (clearWorkspaceData) clearWorkspaceData()
    sendJson(res, 200, { ok: true })
  })
}
