import {
  buildPythonImportCheckScript,
  buildSimilarityFallbackMatrix,
  buildTrendForecastResponse
} from '../serviceFallbacks.js'

export default function register(router, { sendJson, readJsonBody, runPythonService, runPythonJson, getAllAccidents }) {
  router.post('/api/semantic/similarity', async (req, res, url) => {
    let body
    try {
      body = await readJsonBody(req)
      const result = await runPythonService('similarity_service.py', body)
      if (['missing', 'error', 'failed'].includes(result?.status)) {
        throw new Error(result.message || result.reason || 'similarity_service.py returned an error status')
      }
      sendJson(res, 200, { status: 'ok', ...result })
    } catch (e) {
      const rowsA = Array.isArray(body?.rowsA) ? body.rowsA : (Array.isArray(body?.texts_a) ? body.texts_a : [])
      const rowsB = Array.isArray(body?.rowsB) ? body.rowsB : (Array.isArray(body?.texts_b) ? body.texts_b : [])
      sendJson(res, 200, { status: 'fallback', message: e.message, matrix: buildSimilarityFallbackMatrix(rowsA, rowsB) })
    }
  })

  router.post('/api/trend/forecast', async (req, res, url) => {
    let body
    try {
      body = await readJsonBody(req)
      const allAccidents = typeof getAllAccidents === 'function' ? getAllAccidents() : []
      const years = Array.isArray(body?.years) ? body.years : []
      const counts = Array.isArray(body?.counts) ? body.counts : []
      const steps = Number(body?.steps) > 0 ? Number(body.steps) : 3
      const historicalSeries = buildTrendForecastResponse({ accidents: allAccidents }).forecast
      const result = await runPythonService('trend_service.py', {
        years: years.length > 0 ? years : historicalSeries.map((item) => item.year),
        counts: counts.length > 0 ? counts : historicalSeries.map((item) => item.count),
        steps
      })
      if (['missing', 'error', 'failed'].includes(result?.status)) {
        throw new Error(result.message || result.reason || 'trend_service.py returned an error status')
      }
      const forecast = buildTrendForecastResponse({
        accidents: years.length === 0 || counts.length === 0 ? allAccidents : [],
        years: years.length > 0 ? years : historicalSeries.map((item) => item.year),
        counts: counts.length > 0 ? counts : historicalSeries.map((item) => item.count),
        steps,
        serviceResult: result
      })
      sendJson(res, 200, {
        ...forecast,
        status: forecast.degraded ? 'degraded' : 'ok'
      })
    } catch (e) {
      sendJson(res, 200, {
        status: 'fallback',
        message: e.message,
        ...buildTrendForecastResponse({
          accidents: typeof getAllAccidents === 'function' ? getAllAccidents() : [],
          years: Array.isArray(body?.years) ? body.years : [],
          counts: Array.isArray(body?.counts) ? body.counts : [],
          steps: Number(body?.steps) > 0 ? Number(body.steps) : 3
        })
      })
    }
  })

  router.get('/api/deps/check', async (req, res, url) => {
    const checkScript = buildPythonImportCheckScript([
      'pgmpy',
      'statsmodels',
      'sentence_transformers',
      'torch_geometric',
      'pyswarm'
    ])
    try {
      const result = await runPythonJson(['-c', checkScript])
      sendJson(res, 200, { status: result.missing?.length ? 'missing' : 'ok', ...result })
    } catch (e) {
      sendJson(res, 503, { status: 'missing', message: e.message, modules: {}, missing: ['pgmpy', 'statsmodels', 'sentence_transformers', 'torch_geometric', 'pyswarm'] })
    }
  })
}
