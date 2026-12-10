export function createAnalysisWarmup({
  defaultLimit,
  traceWarmFields,
  analysisCacheTypes,
  getAllAccidents,
  calculateSeverityScore,
  getDatasetSignature,
  buildTraceFullCacheKey,
  getCachedAnalysis,
  saveAnalysisCache,
  buildFullTrace,
  buildForwardPredict,
  buildScenarioInputFromAccident,
  buildScenarioCacheKey,
  toTraceServiceInput,
  runPythonService
}) {
  let analysisWarmupTimer = null
  let analysisWarmupRunning = false
  let analysisWarmupPendingReason = null
  const DEFAULT_ANALYSIS_PREWARM_LIMIT = defaultLimit
  const TRACE_WARM_FIELDS = traceWarmFields
  const ANALYSIS_CACHE_TYPES = analysisCacheTypes
function getWarmupAccidents(limit = DEFAULT_ANALYSIS_PREWARM_LIMIT) {
  if (limit <= 0) {
    return []
  }

  return getAllAccidents()
    .slice()
    .sort((a, b) => calculateSeverityScore(b) - calculateSeverityScore(a) || Number(b.id || 0) - Number(a.id || 0))
    .slice(0, limit)
}

async function warmPersistentAnalysisCache(reason = 'startup') {
  if (analysisWarmupRunning) {
    analysisWarmupPendingReason = reason
    return
  }

  const accidents = getWarmupAccidents(DEFAULT_ANALYSIS_PREWARM_LIMIT)
  if (!accidents.length) {
    return
  }

  analysisWarmupRunning = true
  const startedAt = Date.now()
  const datasetSignature = getDatasetSignature()

  let traceReady = 0
  let predictReady = 0

  console.log(`[analysis-cache] Warm-up started (${reason}) for ${accidents.length} accidents`)

  try {
    for (const accident of accidents) {
      const traceCacheKey = buildTraceFullCacheKey(accident.id, TRACE_WARM_FIELDS)
      if (!getCachedAnalysis(ANALYSIS_CACHE_TYPES.traceFull, traceCacheKey, datasetSignature)) {
        const traceStartedAt = Date.now()
        try {
          const traceResult = await buildFullTrace(Number(accident.id), {
            fields: TRACE_WARM_FIELDS,
            runPythonService,
            getAllAccidents
          })
          if (traceResult) {
            saveAnalysisCache({
              cacheType: ANALYSIS_CACHE_TYPES.traceFull,
              cacheKey: traceCacheKey,
              datasetSignature,
              accidentId: accident.id,
              payload: { accidentId: Number(accident.id), fields: TRACE_WARM_FIELDS },
              result: traceResult,
              elapsedMs: Date.now() - traceStartedAt
            })
          }
        } catch (error) {
          console.warn(`[analysis-cache] trace_full warm-up failed for accident ${accident.id}:`, error.message)
        }
      }
      traceReady++

      const predictInput = buildScenarioInputFromAccident(accident)
      const predictCacheKey = buildScenarioCacheKey(ANALYSIS_CACHE_TYPES.forwardPredict, predictInput)
      if (!getCachedAnalysis(ANALYSIS_CACHE_TYPES.forwardPredict, predictCacheKey, datasetSignature)) {
        const predictStartedAt = Date.now()
        try {
          const predictResult = await buildForwardPredict(toTraceServiceInput(predictInput), {
            runPythonService,
            getAllAccidents,
            enableBn: false
          })
          if (predictResult) {
            saveAnalysisCache({
              cacheType: ANALYSIS_CACHE_TYPES.forwardPredict,
              cacheKey: predictCacheKey,
              datasetSignature,
              accidentId: accident.id,
              payload: predictInput,
              result: predictResult,
              elapsedMs: Date.now() - predictStartedAt
            })
          }
        } catch (error) {
          console.warn(`[analysis-cache] forward_predict warm-up failed for accident ${accident.id}:`, error.message)
        }
      }
      predictReady++
      // 让步事件循环，避免预热期间长时间占满 CPU 而饿死首次页面请求
      await new Promise((resolve) => setImmediate(resolve))
    }
  } finally {
    analysisWarmupRunning = false
    console.log(`[analysis-cache] Warm-up complete in ${Date.now() - startedAt}ms (trace=${traceReady}, predict=${predictReady})`)
    if (analysisWarmupPendingReason) {
      const nextReason = analysisWarmupPendingReason
      analysisWarmupPendingReason = null
      scheduleAnalysisWarmup(nextReason)
    }
  }
}

function scheduleAnalysisWarmup(reason = 'startup') {
  if (analysisWarmupTimer) {
    clearTimeout(analysisWarmupTimer)
  }
  analysisWarmupTimer = setTimeout(() => {
    analysisWarmupTimer = null
    void warmPersistentAnalysisCache(reason)
  }, 1200)
}
  return {
    scheduleAnalysisWarmup,
    stop() {
      if (analysisWarmupTimer) clearTimeout(analysisWarmupTimer)
      analysisWarmupTimer = null
    }
  }
}
