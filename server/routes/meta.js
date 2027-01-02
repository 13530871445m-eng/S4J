export default function register(router, {
  sendJson,
  getAllRiskPoints,
  getLecConfig,
  getAiConfig,
  getAllAccidents,
  summarizeAccimapValidation,
  databasePath = '',
  capabilities = [],
  getPythonSidecarStatus
}) {
  router.get('/api/health', async (req, res, url) => {
    let pythonSidecar = { state: 'stopped', pid: null, rssMb: null }
    if (typeof getPythonSidecarStatus === 'function') {
      pythonSidecar = await getPythonSidecarStatus({ start: true })
    }
    sendJson(res, 200, {
      status: 'ok',
      ok: true,
      ready: true,
      databaseConfigured: Boolean(String(databasePath || '').trim()),
      capabilities,
      pythonSidecar: {
        state: pythonSidecar?.state || 'stopped',
        pid: pythonSidecar?.pid ?? null,
        rssMb: pythonSidecar?.rssMb ?? null
      }
    })
  })

  router.get('/api/bootstrap', (req, res, url) => {
    const accidents = getAllAccidents()
    sendJson(res, 200, {
      accidents,
      riskPoints: getAllRiskPoints(),
      lecConfig: getLecConfig(),
      aiConfig: getAiConfig(false),
      validationSummary: summarizeAccimapValidation({ accidents })
    })
  })
}
