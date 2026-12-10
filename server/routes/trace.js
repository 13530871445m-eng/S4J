export default function registerTrace(router, {
  sendJson,
  readJsonBody,
  getDatasetSignature,
  buildTraceFullCacheKey,
  getCachedAnalysis,
  saveAnalysisCache,
  buildFullTrace,
  clearTraceCache,
  clearAnalysisCache,
  buildReverseTrace,
  getAllAccidents,
  buildScenarioInputFromBody,
  buildScenarioCacheKey,
  analysisCacheTypes,
  runPythonService
}) {
  router.get('/api/trace/full/:accidentId', async (_req, res, url, params) => {
    const accidentId = Number(params.accidentId)
    if (!Number.isFinite(accidentId)) {
      sendJson(res, 400, { message: '无效的事故 ID' })
      return
    }
    try {
      const fieldsParam = url.searchParams.get('fields')
      const fields = fieldsParam ? fieldsParam.split(',') : []
      const datasetSignature = getDatasetSignature()
      const cacheKey = buildTraceFullCacheKey(accidentId, fields)
      const cached = getCachedAnalysis(analysisCacheTypes.traceFull, cacheKey, datasetSignature)
      const result = cached?.result || await (async () => {
        const startedAt = Date.now()
        const computed = await buildFullTrace(accidentId, { fields, runPythonService, getAllAccidents })
        if (computed) {
          saveAnalysisCache({
            cacheType: analysisCacheTypes.traceFull,
            cacheKey,
            datasetSignature,
            accidentId,
            payload: { accidentId, fields: [...new Set(fields)].sort() },
            result: computed,
            elapsedMs: Date.now() - startedAt
          })
        }
        return computed
      })()
      sendJson(res, result ? 200 : 404, result || { message: '未找到对应的事故记录' })
    } catch (error) {
      console.error('[trace/full] 溯源计算失败:', error.message)
      sendJson(res, 503, { message: `溯源计算失败: ${error.message}` })
    }
  })

  router.post('/api/trace/cache/clear', (_req, res) => {
    clearTraceCache()
    const cleared = clearAnalysisCache()
    sendJson(res, 200, { ok: true, cleared })
  })

  router.post('/api/trace/reverse', async (req, res) => {
    const body = await readJsonBody(req)
    if (!body.事故名称 && !body.accidentName && !body.事故类型 && !body.accidentType && !body.processEquip && !body.工艺设备) {
      sendJson(res, 400, { message: '请提供至少一个事故描述字段（事故名称、事故类型、工艺设备等）' })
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
        行业: body.行业 || body.industry || '',
        直接原因: body.直接原因 || body.directCause || '',
        间接原因: body.间接原因 || body.indirectCause || '',
        accimapCauses: Array.isArray(body.accimapCauses) ? body.accimapCauses : [],
        死亡人数: Number(body.死亡人数 || body.deaths || 0),
        受伤人数: Number(body.受伤人数 || body.injuries || 0),
        经济损失: body.经济损失 || body.economicLoss || ''
      }
      const normalizedInput = buildScenarioInputFromBody(body)
      const datasetSignature = getDatasetSignature()
      const cacheKey = buildScenarioCacheKey(analysisCacheTypes.reverseTrace, normalizedInput)
      const cached = getCachedAnalysis(analysisCacheTypes.reverseTrace, cacheKey, datasetSignature)
      const result = cached?.result || await (async () => {
        const startedAt = Date.now()
        const computed = await buildReverseTrace(inputAccident, { runPythonService, getAllAccidents })
        if (computed) {
          saveAnalysisCache({
            cacheType: analysisCacheTypes.reverseTrace,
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
      console.error('[trace/reverse] 反向溯源失败:', error.message)
      sendJson(res, 503, { message: `反向溯源计算失败: ${error.message}` })
    }
  })
}
