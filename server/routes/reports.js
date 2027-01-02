export default function registerReports(router, {
  sendJson,
  readJsonBody,
  createReportImportResponse,
  logAiRun
}) {
  router.post('/api/reports/parse', async (req, res) => {
    const body = await readJsonBody(req)
    try {
      const response = await createReportImportResponse(body)
      logAiRun('report-import', {
        fileName: body?.fileName || '',
        hasFileBase64: Boolean(body?.fileBase64),
        hasReportText: Boolean(body?.reportText)
      }, response)
      sendJson(res, 200, response)
    } catch (error) {
      const detail = String(error?.message || '')
      const message = detail.includes('未能获取事故报告正文')
        ? detail
        : '事故报告解析失败：请上传包含可复制文本的 PDF，或直接粘贴报告正文。'
      sendJson(res, 400, { code: 'REPORT_PARSE_FAILED', message })
    }
  })
}
