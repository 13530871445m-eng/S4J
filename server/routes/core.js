export default function register(router, { sendJson, getLecConfig, getAiConfig, saveAiConfig, createTraceAiResponse, createPredictAiResponse, createSolutionAiResponse, logAiRun, readJsonBody, db, DEFAULT_LEC_CONFIG }) {
  router.get('/api/lec/config', (req, res, url) => {
    sendJson(res, 200, { item: getLecConfig() })
  })

  router.put('/api/lec/config', async (req, res, url) => {
    const body = await readJsonBody(req)
    const nextConfig = { ...DEFAULT_LEC_CONFIG, ...body }
    db.prepare(`
      INSERT INTO lec_config (id, payload, updated_at) VALUES (1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
    `).run(JSON.stringify(nextConfig), new Date().toISOString())
    sendJson(res, 200, { item: nextConfig })
  })

  router.get('/api/ai/config', (req, res, url) => {
    sendJson(res, 200, { item: getAiConfig(false) })
  })

  router.put('/api/ai/config', async (req, res, url) => {
    const body = await readJsonBody(req)
    sendJson(res, 200, { item: saveAiConfig(body) })
  })

  router.post('/api/ai/trace', async (req, res, url) => {
    const body = await readJsonBody(req)
    const response = await createTraceAiResponse(body)
    logAiRun('trace', body, response)
    sendJson(res, 200, response)
  })

  router.post('/api/ai/predict', async (req, res, url) => {
    const body = await readJsonBody(req)
    const response = await createPredictAiResponse(body)
    logAiRun('predict', body, response)
    sendJson(res, 200, response)
  })

  router.post('/api/ai/solution', async (req, res, url) => {
    const body = await readJsonBody(req)
    const response = await createSolutionAiResponse(body)
    logAiRun('solution', body, response)
    sendJson(res, 200, response)
  })
}
