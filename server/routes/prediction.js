export default function registerPrediction(router, {
  sendJson,
  readJsonBody,
  getDatasetSignature,
  getCachedAnalysis,
  saveAnalysisCache,
  buildForwardPredict,
  getAllAccidents,
  buildScenarioInputFromBody,
  buildScenarioCacheKey,
  analysisCacheTypes,
  hasPythonRuntimeForScript,
  runPythonService
}) {
  router.post('/api/predict/forward', async (req, res) => {
    const body = await readJsonBody(req)
    if (!body.事故名称 && !body.accidentName && !body.事故类型 && !body.accidentType && !body.processEquip && !body.工艺设备) {
      sendJson(res, 400, { message: '请提供至少一个事故描述字段' })
      return
    }
    try {
      const inputAccident = {
        事故名称: body.事故名称 || body.accidentName || '',
        事故类型: body.事故类型 || body.accidentType || '',
        工艺设备: body.工艺设备 || body.processEquip || '',
        工艺操作: body.工艺操作 || body.processOperation || '',
        单元操作: body.单元操作 || body.unitOperation || '',
        运营阶段: body.运营阶段 || body.operationStage || '',
        化工工艺: body.化工工艺 || body.chemProcess || '',
        事故等级: body.事故等级 || body.accidentLevel || '',
        accimapCauses: Array.isArray(body.accimapCauses) ? body.accimapCauses : [],
        直接原因: body.直接原因 || body.directCause || '',
        间接原因: body.间接原因 || body.indirectCause || ''
      }
      const normalizedInput = buildScenarioInputFromBody(body)
      const datasetSignature = getDatasetSignature()
      const cacheKey = buildScenarioCacheKey(analysisCacheTypes.forwardPredict, normalizedInput)
      const cached = getCachedAnalysis(analysisCacheTypes.forwardPredict, cacheKey, datasetSignature)
      const result = cached?.result || await (async () => {
        const startedAt = Date.now()
        const computed = await buildForwardPredict(inputAccident, {
          runPythonService,
          getAllAccidents,
          enableBn: hasPythonRuntimeForScript('bn_service.py')
        })
        if (computed) {
          saveAnalysisCache({
            cacheType: analysisCacheTypes.forwardPredict,
            cacheKey,
            datasetSignature,
            payload: normalizedInput,
            result: computed,
            elapsedMs: Date.now() - startedAt
          })
        }
        return computed
      })()
      sendJson(res, 200, result)
    } catch (error) {
      console.error('[predict/forward] 前向预测失败:', error.message)
      sendJson(res, 503, { message: `前向预测失败: ${error.message}` })
    }
  })
}
