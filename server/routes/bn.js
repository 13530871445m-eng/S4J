export default function register(router, { sendJson, readJsonBody, resolveAccidentReference, computeAccimapBnInference, computeAccimapBnIntervention, buildSensorEvidenceFromPayload, findSimilarAccimapCases, summarizeAccimapValidation, getAllAccidents, runPythonService, inspectGnnInference, runGnnInference }) {
  router.post('/api/bn/infer', async (req, res, url) => {
    const body = await readJsonBody(req)
    if (body && Object.prototype.hasOwnProperty.call(body, 'model') && !body.accidentId && !body.accident && !body.id) {
      try {
        const result = await runPythonService('bn_service.py', { cmd: 'inference', ...body })
        sendJson(res, 200, { status: 'ok', ...result })
      } catch (error) {
        const status = Number(error?.statusCode) === 400 || Number(error?.statusCode) === 422 ? 400 : 503
        sendJson(res, status, { status: 'error', code: error?.code || 'PYTHON_SERVICE_BUSINESS_ERROR', message: error?.message || 'BN 推理失败。' })
      }
      return
    }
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
    const limit = Number(body.limit) > 0 ? Number(body.limit) : 5
    const inspection = typeof inspectGnnInference === 'function' ? inspectGnnInference() : { available: false }
    if (inspection.available && typeof runGnnInference === 'function') {
      const inferred = await runGnnInference({ accident, accidents, limit })
      if (inferred?.status === 'ok') {
        sendJson(res, 200, {
          queryCaseId: accident.id ?? null,
          queryCaseName: accident.事故名称 || '',
          method: inferred.method || 'gnn-node-score-cosine',
          status: 'research',
          inference: { available: true, runId: inferred.runId || null },
          limitations: inferred.limitations || ['GNN 推理仍属研究状态，未完成冻结验证。'],
          topMatches: inferred.topMatches || [],
          queryNodeScores: inferred.queryNodeScores || null
        })
        return
      }
    }
    sendJson(res, 200, {
      queryCaseId: accident.id ?? null,
      queryCaseName: accident.事故名称 || '',
      method: 'accimap-cause-overlap',
      status: 'research',
      inference: {
        available: false,
        missing: inspection.missing || ['trained-model'],
        reason: inspection.limitations?.[0] || '当前相似检索基于 AcciMap 原因重叠，不是已部署的 GNN 推理。'
      },
      limitations: ['当前相似检索基于 AcciMap 原因重叠，不是已部署的 GNN 推理。'],
      topMatches: findSimilarAccimapCases({ accident, allAccidents: accidents, limit })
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
      const status = Number(e?.statusCode) === 400 || Number(e?.statusCode) === 422 ? 400 : 503
      sendJson(res, status, { status: status === 400 ? 'error' : 'fallback', degraded: status !== 400, code: e?.code, message: e.message, accidentProbability: null, nodePosteriors: [], levelPosteriors: [], dominantPaths: [] })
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
