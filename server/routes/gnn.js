export default function register(router, { sendJson, readJsonBody, buildGnnExportPayload, startGnnTraining, listGnnRuns, readRunStatus, getPythonExecutable, checkGnnDependencies, inspectGnnInference, runGnnInference, resolveAccidentReference, DEFAULT_GNN_SOURCE_DIR }) {
  router.get('/api/gnn/export', (req, res, url) => {
    sendJson(res, 200, buildGnnExportPayload())
  })

  router.get('/api/gnn/dependencies', async (req, res, url) => {
    sendJson(res, 200, {
      pythonExecutable: getPythonExecutable(),
      sourceDir: DEFAULT_GNN_SOURCE_DIR,
      inference: typeof inspectGnnInference === 'function' ? inspectGnnInference() : { available: false, missing: ['trained-model'] },
      ...(await checkGnnDependencies())
    })
  })

  router.get('/api/gnn/inference/status', (req, res) => {
    sendJson(res, 200, typeof inspectGnnInference === 'function'
      ? inspectGnnInference()
      : { available: false, missing: ['trained-model'], method: 'accimap-cause-overlap' })
  })

  router.post('/api/gnn/infer', async (req, res) => {
    if (typeof runGnnInference !== 'function' || typeof resolveAccidentReference !== 'function') {
      sendJson(res, 503, { status: 'unavailable', message: 'GNN 推理服务不可用。' })
      return
    }
    const body = await readJsonBody(req)
    const { accident, accidents } = resolveAccidentReference(body)
    if (!accident) {
      sendJson(res, 404, { message: '未找到对应的事故记录。' })
      return
    }
    const result = await runGnnInference({
      accident,
      accidents,
      limit: Number(body.limit) > 0 ? Number(body.limit) : 5
    })
    sendJson(res, result.status === 'ok' ? 200 : 503, result)
  })

  router.post('/api/gnn/train', async (req, res, url) => {
    const body = await readJsonBody(req)
    const status = await startGnnTraining(body)
    sendJson(res, 200, status)
  })

  router.get('/api/gnn/runs', (req, res, url) => {
    sendJson(res, 200, { items: listGnnRuns() })
  })

  router.get('/api/gnn/train/:runId', async (req, res, url, params) => {
    const status = readRunStatus(params.runId)
    if (!status) {
      sendJson(res, 404, { message: '未找到对应的训练记录。' })
      return
    }
    sendJson(res, 200, status)
  })
}
