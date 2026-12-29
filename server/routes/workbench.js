import {
  buildAccidentList,
  buildOverview,
  filterAccidents,
  WORKBENCH_ALGORITHM_VERSION
} from '../services/workbench/overview.js'
import { buildHistoricalRiskSummary } from '../services/workbench/historicalRisk.js'
import {
  buildBaseBundle as defaultBuildBaseBundle,
  buildDeepVerifiedBundle as defaultBuildDeepVerifiedBundle,
  buildImmediateBundle as defaultBuildImmediateBundle
} from '../services/workbench/analysisBundle.js'
import { createJobManager } from '../services/workbench/jobManager.js'
import { createWorkbenchReportDocx as defaultCreateWorkbenchReportDocx } from '../services/workbench/reportExport.js'
import { getWorkbenchTrustRuntime } from '../services/workbench/trustRuntime.js'
import { isLegacyIndustrialAdaptersEnabled } from '../app/config.js'
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { hasPermission } from '../auth/permissions.js'
import { validateTelemetrySnapshot } from '../services/workbench/telemetry/contract.js'
import { createRealTelemetryProvider } from '../services/workbench/telemetry/realProvider.js'
import { createSimulationProvider } from '../services/workbench/telemetry/simulationProvider.js'
import { evaluateWarningEvents } from '../services/workbench/warningEngine.js'
import {
  acknowledgeWarning,
  initializeTelemetrySchema,
  listWarningActions,
  listTelemetryHistory,
  listWarningEvents,
  saveTelemetrySnapshot,
  saveWarningEvents,
  addWarningAction
} from '../services/workbench/telemetryRepository.js'

const require = createRequire(import.meta.url)
const configuredAdapterPath = fileURLToPath(new URL('../services/workbench/telemetry/adapters/configuredAdapter.js', import.meta.url))

function createConfiguredTelemetryAdapter(env) {
  if (!existsSync(configuredAdapterPath)) return null
  return require(configuredAdapterPath).createConfiguredTelemetryAdapter(env)
}

function queryObject(url) {
  return Object.fromEntries(url.searchParams.entries())
}

function scopeKey(prefix, query) {
  const sorted = Object.entries(query)
    .filter(([, value]) => value !== '' && value != null)
    .sort(([left], [right]) => left.localeCompare(right))
  return `${prefix}:${JSON.stringify(sorted)}`
}

// 历史风险矩阵（GB 6441 大类 × 等级）与 AcciMap 覆盖率的结构版本。
// 改动矩阵行/列/聚合逻辑或覆盖率口径时递增，使 overview 缓存键随之变化、自动失效旧缓存。
const RISK_MATRIX_SCHEMA_VERSION = '3'

export default function registerWorkbench(router, ctx) {
  const {
    sendJson,
    getAllAccidents,
    getDatasetSignature,
    cache = null,
    algorithmVersion = WORKBENCH_ALGORITHM_VERSION,
    readJsonBody,
    buildReverseTrace,
    buildForwardPredict,
    runPythonService,
    buildBaseBundle = defaultBuildBaseBundle,
    buildDeepVerifiedBundle = defaultBuildDeepVerifiedBundle,
    buildImmediateBundle = defaultBuildImmediateBundle,
    resolveAccidentReference = null,
    createWorkbenchReportDocx = defaultCreateWorkbenchReportDocx,
    sendAttachment,
    db,
    getTrustRuntime = getWorkbenchTrustRuntime,
    baseJobs = createJobManager({ concurrency: 2 }),
    deepJobs = createJobManager({ concurrency: 1 }),
    telemetryProvider = null,
    telemetryProviders = {},
    analysisRateLimiter = null,
    enableLegacyIndustrialAdapters,
    env = process.env
  } = ctx

  if (db && typeof db.exec === 'function') initializeTelemetrySchema(db)

  const legacyIndustrialEnabled = typeof enableLegacyIndustrialAdapters === 'boolean'
    ? enableLegacyIndustrialAdapters
    : isLegacyIndustrialAdaptersEnabled(env)
  const realAdapter = telemetryProviders.realAdapter
    || (legacyIndustrialEnabled ? createConfiguredTelemetryAdapter(env) : null)

  const providers = {
    simulation: telemetryProviders.simulation || telemetryProvider || createSimulationProvider(),
    real: telemetryProviders.real || createRealTelemetryProvider({
      adapter: realAdapter,
      frozen: !legacyIndustrialEnabled,
      env
    }),
    replay: telemetryProviders.replay || null
  }
  const memorySnapshots = []
  const memoryWarnings = []

  function sendTelemetryError(res, error) {
    const status = {
      TELEMETRY_ADAPTER_UNAVAILABLE: 503,
      TELEMETRY_SCENARIO_NOT_FOUND: 404,
      TELEMETRY_STORAGE_UNAVAILABLE: 503,
      WARNING_EVENT_ID_INVALID: 400,
      WARNING_EVENT_NOT_FOUND: 404
    }[error?.code] || 400
    sendJson(res, status, { code: error?.code || 'TELEMETRY_ERROR', message: error?.message || '监测服务暂不可用。' })
  }

  function requireTelemetryPermission(req, res, permission) {
    if (hasPermission(req.auth?.user, permission)) return true
    sendJson(res, req.auth?.user ? 403 : 401, {
      code: req.auth?.user ? 'PERMISSION_DENIED' : 'AUTH_REQUIRED',
      message: req.auth?.user ? '权限不足。' : '请先登录。'
    })
    return false
  }

  function getTelemetryProvider(sourceType) {
    const provider = providers[String(sourceType || 'simulation')]
    if (!provider) {
      const error = new Error(`遥测来源不可用：${sourceType}`)
      error.code = 'TELEMETRY_ADAPTER_UNAVAILABLE'
      throw error
    }
    return provider
  }

  function requireTelemetryStorage() {
    if (db && typeof db.exec === 'function') return
    const error = new Error('监测事件存储不可用。')
    error.code = 'TELEMETRY_STORAGE_UNAVAILABLE'
    throw error
  }

  function warningHistory(providerId) {
    if (db && typeof db.exec === 'function') return listWarningEvents(db, { providerId, limit: 1000 })
    return memoryWarnings.filter((event) => event.providerId === providerId)
  }

  function persistWarnings(events) {
    if (db && typeof db.exec === 'function') return saveWarningEvents(db, events)
    memoryWarnings.splice(0, memoryWarnings.length, ...events)
    return events
  }

  router.get('/api/workbench/telemetry/capabilities', async (req, res) => {
    if (!requireTelemetryPermission(req, res, 'monitor.read')) return
    try {
      const providerEntries = await Promise.all(Object.entries(providers)
        .filter(([, provider]) => provider)
        .map(async ([key, provider]) => {
          const capabilities = typeof provider.getCapabilities === 'function'
            ? await provider.getCapabilities()
            : { available: false }
          return { key, ...capabilities }
        }))
      sendJson(res, 200, {
        providers: providerEntries,
        sourceTypes: Object.keys(providers).filter((key) => providers[key]),
        generatedAt: new Date().toISOString()
      })
    } catch (error) {
      sendTelemetryError(res, error)
    }
  })

  router.get('/api/workbench/telemetry/snapshot', async (req, res, url) => {
    if (!requireTelemetryPermission(req, res, 'monitor.read')) return
    try {
      const sourceType = String(url.searchParams.get('sourceType') || 'simulation')
      const provider = getTelemetryProvider(sourceType)
      const tick = Number(url.searchParams.get('tick'))
      const snapshot = await provider.readSnapshot({
        scenarioId: url.searchParams.get('scenarioId') || 'normal',
        tick: Number.isFinite(tick) ? tick : 0,
        deviceId: url.searchParams.get('deviceId') || undefined
      })
      const previousEvents = warningHistory(snapshot.providerId)
      const evaluation = evaluateWarningEvents(snapshot, {
        previousEvents,
        accidents: getAllAccidents()
      })
      const limitations = [
        ...(Array.isArray(snapshot.limitations) ? snapshot.limitations : []),
        snapshot.sourceType === 'simulation' ? '当前为固定种子仿真数据，不代表现场观测或实时设备状态。' : '',
        snapshot.quality === 'stale' || snapshot.quality === 'invalid' ? '当前快照数据质量不足，不应作为正常运行读数使用。' : ''
      ].filter(Boolean)
      sendJson(res, 200, {
        snapshot: { ...snapshot, storedId: null },
        readOnly: true,
        sourceType: snapshot.sourceType,
        quality: snapshot.quality,
        warnings: evaluation.events,
        transitions: evaluation.transitions,
        limitations
      })
    } catch (error) {
      sendTelemetryError(res, error)
    }
  })

  router.post('/api/workbench/telemetry/replay', async (req, res) => {
    if (!requireTelemetryPermission(req, res, 'warning.manage')) return
    try {
      const body = await (readJsonBody ? readJsonBody(req) : Promise.resolve({}))
      let snapshot
      if (body && body.snapshot && typeof body.snapshot === 'object') {
        snapshot = validateTelemetrySnapshot({
          ...body.snapshot,
          sourceType: body.snapshot.sourceType || 'replay'
        })
      } else {
        const sourceType = String(body?.sourceType || 'simulation')
        const provider = getTelemetryProvider(sourceType)
        const tick = Number(body?.tick)
        snapshot = await provider.readSnapshot({
          scenarioId: body?.scenarioId || 'normal',
          tick: Number.isFinite(tick) ? tick : 0,
          deviceId: body?.deviceId || undefined
        })
      }
      const previousEvents = warningHistory(snapshot.providerId)
      const evaluation = evaluateWarningEvents(snapshot, {
        previousEvents,
        accidents: getAllAccidents()
      })
      const warnings = persistWarnings(evaluation.events)
      let storedId = null
      if (db && typeof db.exec === 'function') storedId = saveTelemetrySnapshot(db, snapshot)
      else memorySnapshots.push(snapshot)
      const limitations = [
        ...(Array.isArray(snapshot.limitations) ? snapshot.limitations : []),
        snapshot.sourceType === 'simulation' ? '当前为固定种子仿真数据，不代表现场观测或实时设备状态。' : '',
        snapshot.quality === 'stale' || snapshot.quality === 'invalid' ? '当前快照数据质量不足，不应作为正常运行读数使用。' : ''
      ].filter(Boolean)
      sendJson(res, 201, {
        snapshot: { ...snapshot, storedId },
        sourceType: snapshot.sourceType,
        quality: snapshot.quality,
        warnings,
        transitions: evaluation.transitions,
        limitations
      })
    } catch (error) {
      sendTelemetryError(res, error)
    }
  })

  router.get('/api/workbench/telemetry/history', (req, res, url) => {
    if (!requireTelemetryPermission(req, res, 'monitor.read')) return
    try {
      const providerId = url.searchParams.get('providerId') || ''
      const items = db && typeof db.exec === 'function'
        ? listTelemetryHistory(db, {
          providerId,
          from: url.searchParams.get('from') || '',
          to: url.searchParams.get('to') || '',
          limit: url.searchParams.get('limit') || undefined
        })
        : memorySnapshots.filter((item) => !providerId || item.providerId === providerId)
      sendJson(res, 200, { items, sourceType: items[0]?.sourceType || null, quality: items[0]?.quality || null })
    } catch (error) {
      sendTelemetryError(res, error)
    }
  })

  router.get('/api/workbench/warnings', (req, res, url) => {
    if (!requireTelemetryPermission(req, res, 'monitor.read')) return
    try {
      const events = db && typeof db.exec === 'function'
        ? listWarningEvents(db, {
          providerId: url.searchParams.get('providerId') || '',
          state: url.searchParams.get('state') || '',
          limit: url.searchParams.get('limit') || undefined
        })
        : memoryWarnings.slice()
      sendJson(res, 200, { events, items: events })
    } catch (error) {
      sendTelemetryError(res, error)
    }
  })

  router.post('/api/workbench/warnings/:id/ack', async (req, res, _url, params) => {
    if (!requireTelemetryPermission(req, res, 'warning.ack')) return
    try {
      requireTelemetryStorage()
      const body = await (readJsonBody ? readJsonBody(req) : Promise.resolve({}))
      const event = acknowledgeWarning(db, params.id, req.auth.user.id, body.note || '')
      sendJson(res, 200, { event })
    } catch (error) {
      sendTelemetryError(res, error)
    }
  })

  router.post('/api/workbench/warnings/:id/actions', async (req, res, _url, params) => {
    if (!requireTelemetryPermission(req, res, 'warning.manage')) return
    try {
      requireTelemetryStorage()
      const body = await (readJsonBody ? readJsonBody(req) : Promise.resolve({}))
      const action = addWarningAction(db, params.id, { ...body, actorId: req.auth.user.id })
      sendJson(res, 201, { action })
    } catch (error) {
      sendTelemetryError(res, error)
    }
  })

  function analysisCacheKey(cacheType, accidentId, datasetSignature) {
    return {
      cacheType,
      scopeKey: String(accidentId),
      datasetSignature,
      algorithmVersion
    }
  }

  function findAccident(accidentId) {
    const normalizedId = String(accidentId ?? '')
    if (typeof resolveAccidentReference === 'function') {
      const resolved = resolveAccidentReference({ accidentId: normalizedId })
      if (resolved?.accident) return resolved.accident
    }
    return getAllAccidents().find((item) => String(item?.id ?? '') === normalizedId) || null
  }

  function scheduleDeepVerification({ accident, accidents, baseBundle, datasetSignature }) {
    if (typeof runPythonService !== 'function') return null
    const accidentId = String(accident.id)
    const deepKey = `workbench:deep:${datasetSignature}:${algorithmVersion}:${accidentId}`
    const promise = deepJobs.run(deepKey, async () => {
      const verified = await buildDeepVerifiedBundle(baseBundle, accident, {
        accidents,
        buildReverseTrace,
        buildForwardPredict,
        runPythonService,
        algorithmVersion
      })
      cache?.set({
        ...analysisCacheKey('workbench_deep_verification', accidentId, datasetSignature),
        accidentId,
        result: verified,
        status: verified?.deepVerification?.status || 'ready'
      })
      return verified
    }, { priority: 10 })
    promise.catch(() => {})
    return { key: deepKey, promise }
  }

  router.get('/api/workbench/trust', async (_req, res) => {
    const datasetSignature = getDatasetSignature()
    const { sourceRegistry, modelRegistry } = getTrustRuntime({ db, datasetSignature })
    sendJson(res, 200, {
      sources: sourceRegistry.list(),
      models: modelRegistry.list(),
      generatedAt: new Date().toISOString()
    })
  })

  router.get('/api/workbench/overview', async (_req, res, url) => {
    const query = queryObject(url)
    const datasetSignature = getDatasetSignature()
    const key = {
      cacheType: 'workbench_overview',
      scopeKey: scopeKey('overview', query),
      datasetSignature,
      algorithmVersion,
      schemaVersion: RISK_MATRIX_SCHEMA_VERSION
    }
    const cached = cache?.get(key)
    const cachedHistoricalRisk = cached?.result?.historicalRisk
    const cachedSummaryIsUsable = cachedHistoricalRisk
      && typeof cachedHistoricalRisk === 'object'
      && Number.isFinite(Number(cachedHistoricalRisk.sampleCount))
      && Array.isArray(cachedHistoricalRisk.standardRiskDistribution)
      && Number.isFinite(Number(cachedHistoricalRisk.accidentGradeInferenceCount))
      && cachedHistoricalRisk.accimapCoverage
      && Number.isFinite(Number(cachedHistoricalRisk.accimapCoverage.completeCount))
      && Number.isFinite(Number(cachedHistoricalRisk.accimapCoverage.completeRate))
    if (cached?.result && cachedSummaryIsUsable) {
      sendJson(res, 200, {
        ...cached.result,
        meta: { ...cached.result.meta, cacheHit: true, source: 'server' }
      })
      return
    }

    const accidents = getAllAccidents()
    const meta = { datasetSignature, algorithmVersion }
    const result = {
      ...buildOverview(accidents, query, meta),
      historicalRisk: buildHistoricalRiskSummary(filterAccidents(accidents, query), query, meta)
    }
    cache?.set({ ...key, result })
    sendJson(res, 200, result)
  })

  router.get('/api/workbench/accidents', async (_req, res, url) => {
    const query = queryObject(url)
    const datasetSignature = getDatasetSignature()
    const key = {
      cacheType: 'workbench_accident_list',
      scopeKey: scopeKey('accidents', query),
      datasetSignature,
      algorithmVersion
    }
    const cached = cache?.get(key)
    if (cached?.result) {
      sendJson(res, 200, {
        ...cached.result,
        meta: { ...cached.result.meta, cacheHit: true, source: 'server' }
      })
      return
    }

    const result = buildAccidentList(getAllAccidents(), query, { datasetSignature, algorithmVersion })
    cache?.set({ ...key, result })
    sendJson(res, 200, result)
  })

  router.post('/api/workbench/analysis', async (req, res) => {
    if (analysisRateLimiter) {
      let allowed = false
      analysisRateLimiter(req, res, () => { allowed = true })
      if (!allowed) return
    }
    const body = await readJsonBody(req)
    const accidentId = String(body?.accidentId ?? '')
    const accident = findAccident(accidentId)
    if (!accident) {
      sendJson(res, 404, { message: '未找到事故记录。' })
      return
    }

    const datasetSignature = getDatasetSignature()
    const deepCacheKey = analysisCacheKey('workbench_deep_verification', accidentId, datasetSignature)
    const deepCached = cache?.get(deepCacheKey)
    if (deepCached?.result) {
      sendJson(res, 200, { status: 'ready', bundle: deepCached.result })
      return
    }

    const baseCacheKey = analysisCacheKey('workbench_base_bundle', accidentId, datasetSignature)
    const baseCached = cache?.get(baseCacheKey)
    if (baseCached?.result) {
      const accidents = getAllAccidents()
      scheduleDeepVerification({ accident, accidents, baseBundle: baseCached.result, datasetSignature })
      sendJson(res, 200, { status: 'base_ready', bundle: baseCached.result })
      return
    }

    const immediate = await buildImmediateBundle(accident, {
      accidents: [],
      datasetSignature,
      algorithmVersion
    })
    sendJson(res, 200, { status: 'partial', bundle: immediate })

    const jobId = `workbench:base:${datasetSignature}:${algorithmVersion}:${accidentId}`
    const promise = baseJobs.run(jobId, async () => {
      const accidents = getAllAccidents()
      const bundle = await buildBaseBundle(accident, {
        accidents,
        buildReverseTrace,
        buildForwardPredict,
        datasetSignature,
        algorithmVersion
      })
      cache?.set({
        ...baseCacheKey,
        accidentId,
        result: bundle,
        status: 'base_ready'
      })
      scheduleDeepVerification({ accident, accidents, baseBundle: bundle, datasetSignature })
      return bundle
    }, { priority: 100 })
    promise.catch(() => {})
  })

  function analysisRevision(kind, entry) {
    return `${kind}:${entry?.status || 'ready'}:${entry?.updatedAt || entry?.result?.meta?.computedAt || '0'}`
  }

  function sendAnalysisState(res, url, payload) {
    const known = String(url?.searchParams?.get('revision') || '')
    if (payload.bundle && known && known === payload.revision) {
      sendJson(res, 200, {
        status: payload.status,
        revision: payload.revision,
        unchanged: true,
        ...(payload.message ? { message: payload.message } : {})
      })
      return
    }
    sendJson(res, 200, payload)
  }

  router.get('/api/workbench/analysis/:accidentId/status', async (_req, res, url, params) => {
    const accidentId = String(params.accidentId ?? '')
    const datasetSignature = getDatasetSignature()
    const deepCached = cache?.get(analysisCacheKey('workbench_deep_verification', accidentId, datasetSignature))
    if (deepCached?.result) {
      sendAnalysisState(res, url, {
        status: 'ready',
        revision: analysisRevision('deep', deepCached),
        bundle: deepCached.result
      })
      return
    }

    const baseCached = cache?.get(analysisCacheKey('workbench_base_bundle', accidentId, datasetSignature))
    const baseJobId = `workbench:base:${datasetSignature}:${algorithmVersion}:${accidentId}`
    const deepJobId = `workbench:deep:${datasetSignature}:${algorithmVersion}:${accidentId}`
    const baseJobStatus = baseJobs.getStatus(baseJobId)
    const deepJobStatus = deepJobs.getStatus(deepJobId)
    if (baseCached?.result) {
      if (deepJobStatus?.status === 'failed') {
        const message = deepJobStatus.error || 'Python 深度校验失败。'
        sendAnalysisState(res, url, {
          status: 'fallback',
          revision: `fallback:${analysisRevision('base', baseCached)}:${message}`,
          message,
          bundle: {
            ...baseCached.result,
            deepVerification: { status: 'fallback', source: 'node', message },
            meta: { ...baseCached.result.meta, fallback: true }
          }
        })
        return
      }
      sendAnalysisState(res, url, {
        status: 'pending',
        revision: analysisRevision('base', baseCached),
        bundle: baseCached.result
      })
      return
    }
    if (baseJobStatus?.status === 'failed') {
      sendJson(res, 200, {
        status: 'failed',
        revision: `failed:${baseJobStatus.error || '基础分析失败。'}`,
        message: baseJobStatus.error || '基础分析失败。'
      })
      return
    }
    sendJson(res, 200, {
      status: 'pending',
      accidentId,
      revision: `waiting:${baseJobStatus?.status || 'idle'}:${deepJobStatus?.status || 'idle'}`
    })
  })

  router.post('/api/workbench/report/docx', async (req, res) => {
    const body = await readJsonBody(req)
    const accidentId = String(body?.accidentId ?? '')
    const datasetSignature = getDatasetSignature()
    if (!accidentId) {
      sendJson(res, 400, { message: '事故 ID 不能为空。' })
      return
    }
    if (body?.datasetSignature && String(body.datasetSignature) !== datasetSignature) {
      sendJson(res, 409, { message: '数据集已变化，请重新执行分析后再导出。' })
      return
    }
    if (body?.algorithmVersion && String(body.algorithmVersion) !== algorithmVersion) {
      sendJson(res, 409, { message: '算法版本已变化，请重新执行分析后再导出。' })
      return
    }
    const deep = cache?.get(analysisCacheKey('workbench_deep_verification', accidentId, datasetSignature))
    const base = cache?.get(analysisCacheKey('workbench_base_bundle', accidentId, datasetSignature))
    const bundle = deep?.result || base?.result
    if (!bundle) {
      sendJson(res, 409, { message: '尚无可导出的已完成分析缓存，请先完成事故分析。' })
      return
    }
    let reportBundle = bundle
    if (db && typeof db.exec === 'function') {
      const historicalRisk = buildHistoricalRiskSummary(getAllAccidents(), {}, {
        datasetSignature,
        algorithmVersion
      })
      const providerId = bundle.warning?.snapshot?.providerId || ''
      const events = listWarningEvents(db, { providerId, limit: 100 })
        .map((event) => ({ ...event, actions: listWarningActions(db, event.id) }))
      reportBundle = {
        ...bundle,
        historicalRisk,
        warning: { ...bundle.warning, events }
      }
    }
    const buffer = await createWorkbenchReportDocx(reportBundle)
    sendAttachment(res, `S4J_事故安全分析报告_${accidentId}.docx`, buffer)
  })
}
