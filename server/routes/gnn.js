export default function register(router, { sendJson, readJsonBody, buildGnnExportPayload, startGnnTraining, listGnnRuns, readRunStatus, getPythonExecutable, checkGnnDependencies, DEFAULT_GNN_SOURCE_DIR }) {
  router.get('/api/gnn/export', (req, res, url) => {
    sendJson(res, 200, buildGnnExportPayload())
  })

  router.get('/api/gnn/dependencies', async (req, res, url) => {
    sendJson(res, 200, {
      pythonExecutable: getPythonExecutable(),
      sourceDir: DEFAULT_GNN_SOURCE_DIR,
      ...(await checkGnnDependencies())
    })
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
