export default function register(router, {
  sendJson,
  getAllRiskPoints,
  getLecConfig,
  getAiConfig,
  getAllAccidents,
  summarizeAccimapValidation,
  databasePath = '',
  capabilities = []
}) {
  router.get('/api/health', (req, res, url) => {
    sendJson(res, 200, {
      status: 'ok',
      ok: true,
      ready: true,
      databasePath,
      capabilities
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
