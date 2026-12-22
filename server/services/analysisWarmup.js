export function createAnalysisWarmup({
  defaultLimit,
  getAllAccidents,
  calculateSeverityScore,
  getDatasetSignature,
  algorithmVersion,
  buildBaseBundle,
  cache
}) {
  let analysisWarmupTimer = null
  let analysisWarmupRunning = false
  let analysisWarmupPendingReason = null
  const warmupLimit = defaultLimit

  function getWarmupAccidents(accidents, limit = warmupLimit) {
    if (limit <= 0) return []
    return accidents
      .slice()
      .sort((left, right) => calculateSeverityScore(right) - calculateSeverityScore(left) || Number(right.id || 0) - Number(left.id || 0))
      .slice(0, limit)
  }

  function baseCacheKey(accidentId, datasetSignature) {
    return {
      cacheType: 'workbench_base_bundle',
      scopeKey: String(accidentId),
      datasetSignature,
      algorithmVersion
    }
  }

  async function warmPersistentAnalysisCache(reason = 'startup') {
    if (analysisWarmupRunning) {
      analysisWarmupPendingReason = reason
      return
    }

    const accidents = typeof getAllAccidents === 'function' ? getAllAccidents() : []
    const selected = getWarmupAccidents(accidents)
    if (!selected.length || typeof buildBaseBundle !== 'function' || !cache) return

    analysisWarmupRunning = true
    const startedAt = Date.now()
    const datasetSignature = getDatasetSignature()
    let ready = 0

    console.log(`[analysis-cache] Warm-up started (${reason}) for ${selected.length} accidents`)

    try {
      for (const accident of selected) {
        const key = baseCacheKey(accident.id, datasetSignature)
        let computed = false
        if (!cache.get(key)?.result) {
          computed = true
          const bundleStartedAt = Date.now()
          try {
            const bundle = await buildBaseBundle(accident, {
              accidents,
              datasetSignature,
              algorithmVersion
            })
            if (bundle) {
              cache.set({
                ...key,
                accidentId: accident.id,
                result: bundle,
                status: 'base_ready',
                elapsedMs: Date.now() - bundleStartedAt
              })
            }
          } catch (error) {
            console.warn(`[analysis-cache] workbench base warm-up failed for accident ${accident.id}:`, error.message)
          }
        }
        ready += 1
        // 仅在真正计算未命中缓存项时让出短暂时间片，避免与首屏 API 抢占事件循环
        await new Promise((resolve) => (computed ? setTimeout(resolve, 16) : setImmediate(resolve)))
      }
    } finally {
      analysisWarmupRunning = false
      console.log(`[analysis-cache] Warm-up complete in ${Date.now() - startedAt}ms (base=${ready})`)
      if (analysisWarmupPendingReason) {
        const nextReason = analysisWarmupPendingReason
        analysisWarmupPendingReason = null
        scheduleAnalysisWarmup(nextReason)
      }
    }
  }

  function scheduleAnalysisWarmup(reason = 'startup') {
    if (analysisWarmupTimer) clearTimeout(analysisWarmupTimer)
    const delayMs = reason === 'startup' ? 3500 : 1200
    analysisWarmupTimer = setTimeout(() => {
      analysisWarmupTimer = null
      void warmPersistentAnalysisCache(reason)
    }, delayMs)
  }

  return {
    scheduleAnalysisWarmup,
    warmPersistentAnalysisCache,
    stop() {
      if (analysisWarmupTimer) clearTimeout(analysisWarmupTimer)
      analysisWarmupTimer = null
    }
  }
}
