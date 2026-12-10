export default function registerReports(router, {
  sendJson,
  readJsonBody,
  createReportImportResponse,
  logAiRun
}) {
  router.post('/api/reports/parse', async (req, res) => {
    const body = await readJsonBody(req)
    const response = await createReportImportResponse(body)
    logAiRun('report-import', {
      fileName: body?.fileName || '',
      hasFileBase64: Boolean(body?.fileBase64),
      hasReportText: Boolean(body?.reportText)
    }, response)
    sendJson(res, 200, response)
  })
}
