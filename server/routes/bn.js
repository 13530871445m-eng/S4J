export default function register(router, { sendJson, readJsonBody, resolveAccidentReference, computeAccimapBnInference, computeAccimapBnIntervention, buildSensorEvidenceFromPayload, findSimilarAccimapCases, summarizeAccimapValidation, getAllAccidents, runPythonService }) {
  router.post('/api/bn/infer', async (req, res, url) => {
    const body = await readJsonBody(req)
    const { accident, accidents } = resolveAccidentReference(body)
    if (!accident) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    sendJson(res, 200, computeAccimapBnInference({
      accident, allAccidents: accidents,
      sensorEvidence: body.sensorEvidence || {},
      bnEvidence: body.bnEvidence || {}
    }))
  })

  router.post('/api/bn/intervene', async (req, res, url) => {
    const body = await readJsonBody(req)
    const { accident, accidents } = resolveAccidentReference(body)
    if (!accident) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    sendJson(res, 200, computeAccimapBnIntervention({
      accident, allAccidents: accidents,
      interventions: Array.isArray(body.interventions) ? body.interventions : [],
      sensorEvidence: body.sensorEvidence || {}
    }))
  })

  router.post('/api/sensor/refresh', async (req, res, url) => {
    const body = await readJsonBody(req)
    const { accident, accidents } = resolveAccidentReference(body)
    if (!accident) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    const sensorEvidenceState = buildSensorEvidenceFromPayload(body.sensorEvidence || {})
    const inference = computeAccimapBnInference({
      accident, allAccidents: accidents,
      sensorEvidence: body.sensorEvidence || {},
      bnEvidence: body.bnEvidence || {}
    })
    sendJson(res, 200, { accidentId: accident.id ?? null, sensorEvidenceState, inference })
  })

  router.post('/api/gnn/similar', async (req, res, url) => {
    const body = await readJsonBody(req)
    const { accident, accidents } = resolveAccidentReference(body)
    if (!accident) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    sendJson(res, 200, {
      queryCaseId: accident.id ?? null,
      queryCaseName: accident.事故名称 || '',
      method: 'accimap-cause-overlap',
      status: 'research',
      limitations: ['当前相似检索基于 AcciMap 原因重叠，不是已部署的 GNN 推理。'],
      topMatches: findSimilarAccimapCases({ accident, allAccidents: accidents, limit: Number(body.limit) > 0 ? Number(body.limit) : 5 })
    })
  })

  router.get('/api/validation/summary', (req, res, url) => {
    const accidents = getAllAccidents()
    const gnnSimilarResults = accidents.slice(0, Math.min(5, Math.max(0, accidents.length - 1))).map(accident => ({
      queryCaseId: accident.id,
      topMatches: findSimilarAccimapCases({ accident, allAccidents: accidents, limit: 3 })
    }))
    sendJson(res, 200, summarizeAccimapValidation({ accidents, gnnSimilarResults }))
  })

  router.post('/api/bn/inference', async (req, res, url) => {
    try {
      const body = await readJsonBody(req)
      const result = await runPythonService('bn_service.py', { cmd: 'inference', ...body })
      sendJson(res, 200, { status: 'ok', ...result })
    } catch (e) {
      sendJson(res, 503, { status: 'fallback', degraded: true, message: e.message, accidentProbability: null, nodePosteriors: [], levelPosteriors: [], dominantPaths: [] })
    }
  })

  router.post('/api/bn/intervention', async (req, res, url) => {
    try {
      const body = await readJsonBody(req)
      const result = await runPythonService('bn_service.py', { cmd: 'intervention', ...body })
      sendJson(res, 200, { status: 'ok', ...result })
    } catch (e) {
      sendJson(res, 503, { status: 'fallback', degraded: true, message: e.message, baselineRisk: null, intervenedRisk: null, riskReduction: null, nodeChanges: [] })
    }
  })

  router.post('/api/bn/mpe', async (req, res, url) => {
    try {
      const body = await readJsonBody(req)
      const result = await runPythonService('bn_service.py', { cmd: 'mpe', ...body })
      sendJson(res, 200, { status: 'ok', ...result })
    } catch (e) {
      sendJson(res, 503, { status: 'fallback', degraded: true, message: e.message, path: null })
    }
  })
}
