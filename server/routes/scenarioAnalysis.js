import { DEMO_SCENARIO_CATALOG } from '../../shared/config/demoScenarioCatalog.js'
import { SCENARIO_ANALYSIS_CONFIG } from '../../shared/config/scenarioAnalysisConfig.js'
import { SAFETY_BARRIER_CATALOG } from '../../shared/config/safetyBarrierCatalog.js'
import { evaluateBarrier } from '../services/scenarioAnalysis/barrierAssessment.js'
import { getSupportedAccidentTypes, resolveAccidentType } from '../services/scenarioAnalysis/caseCoverage.js'
import { normalizeScenarioText, ScenarioInputError, stableScenarioStringify } from '../services/scenarioAnalysis/evidence.js'
import { evaluateTrace } from '../services/scenarioAnalysis/reconstruction.js'
import { createScenarioReportDocx } from '../services/scenarioAnalysis/reportExport.js'
import { evaluateWarning } from '../services/scenarioAnalysis/warningPrediction.js'

function deepCopy(value) {
  return structuredClone(value)
}

function canonicalizeTracePayload(payload) {
  const canonical = deepCopy(payload ?? {})
  if (Array.isArray(canonical.observedAccidentTypes)) {
    canonical.observedAccidentTypes.sort((left, right) => String(left).localeCompare(String(right)))
  }
  if (Array.isArray(canonical.answers)) {
    canonical.answers.sort((left, right) => {
      const leftKey = `${left?.questionId ?? ''}|${left?.answer ?? ''}`
      const rightKey = `${right?.questionId ?? ''}|${right?.answer ?? ''}`
      return leftKey.localeCompare(rightKey)
    })
  }
  return canonical
}

export function createScenarioLru({ maxEntries = 100, ttlMs = 600000, now = () => Date.now() } = {}) {
  const entries = new Map()

  function get(key) {
    const entry = entries.get(key)
    if (!entry) return null
    if (now() - entry.createdAt >= ttlMs) {
      entries.delete(key)
      return null
    }
    entries.delete(key)
    entries.set(key, entry)
    return deepCopy(entry.value)
  }

  function set(key, value) {
    entries.delete(key)
    entries.set(key, { createdAt: now(), value: deepCopy(value) })
    while (entries.size > maxEntries) entries.delete(entries.keys().next().value)
  }

  return {
    get,
    set,
    clear: () => entries.clear(),
    get size() { return entries.size }
  }
}

function sendScenarioInputError(sendJson, res, error) {
  sendJson(res, 400, { status: error.code, message: error.message })
}

function validateBarrierPayload(payload, accidents) {
  const potentialAccidentType = normalizeScenarioText(payload?.potentialAccidentType)
  if (!potentialAccidentType) throw new ScenarioInputError('empty_observed_types')

  const resolvedType = resolveAccidentType(potentialAccidentType)
  const supportedTypeIds = new Set(getSupportedAccidentTypes(accidents).map((type) => type.id))
  if (!resolvedType || !supportedTypeIds.has(resolvedType.id)) {
    throw new ScenarioInputError('unsupported_accident_type')
  }
}

export default function registerScenarioAnalysis(router, dependencies) {
  const {
    getAllAccidents,
    getCaseLibrarySignature,
    sendJson,
    readJsonBody,
    traceEvaluator = evaluateTrace,
    warningEvaluator = evaluateWarning,
    barrierEvaluator = evaluateBarrier,
    createReportDocx = createScenarioReportDocx,
    sendAttachment,
    now,
    cache: workbenchCache,
    scenarioCache
  } = dependencies
  const cache = scenarioCache || workbenchCache || createScenarioLru({ now })

  router.get('/api/scenario/catalog', (_req, res) => {
    const accidents = getAllAccidents()
    sendJson(res, 200, {
      supportedAccidentTypes: getSupportedAccidentTypes(accidents),
      scenarios: deepCopy(DEMO_SCENARIO_CATALOG),
      barriers: SAFETY_BARRIER_CATALOG.map(({ id, name, description, coveredAccidentTypes }) => ({
        id,
        name,
        description,
        coveredAccidentTypes: deepCopy(coveredAccidentTypes)
      })),
      meta: { algorithmVersion: SCENARIO_ANALYSIS_CONFIG.algorithmVersion }
    })
  })

  router.post('/api/scenario/trace/evaluate', async (req, res) => {
    try {
      const payload = await readJsonBody(req)
      const accidents = getAllAccidents()
      const caseLibrarySignature = getCaseLibrarySignature()
      const key = stableScenarioStringify({
        algorithmVersion: SCENARIO_ANALYSIS_CONFIG.algorithmVersion,
        caseLibrarySignature,
        payload: canonicalizeTracePayload(payload)
      })
      const cached = cache.get(key)
      if (cached) {
        cached.meta = { ...cached.meta, cacheHit: true }
        sendJson(res, 200, cached)
        return
      }

      const result = await traceEvaluator({ payload, accidents, caseLibrarySignature })
      const response = { ...result, meta: { ...result?.meta, cacheHit: false } }
      cache.set(key, response)
      sendJson(res, 200, response)
    } catch (error) {
      if (error instanceof ScenarioInputError) {
        sendScenarioInputError(sendJson, res, error)
        return
      }
      throw error
    }
  })

  router.post('/api/scenario/warning/evaluate', async (req, res) => {
    try {
      const payload = await readJsonBody(req)
      const result = await warningEvaluator({
        payload,
        accidents: getAllAccidents(),
        caseLibrarySignature: getCaseLibrarySignature()
      })
      sendJson(res, 200, result)
    } catch (error) {
      if (error instanceof ScenarioInputError) {
        sendScenarioInputError(sendJson, res, error)
        return
      }
      throw error
    }
  })

  router.post('/api/scenario/barrier/evaluate', async (req, res) => {
    try {
      const payload = await readJsonBody(req)
      validateBarrierPayload(payload, getAllAccidents())
      const result = await barrierEvaluator(payload)
      sendJson(res, 200, result)
    } catch (error) {
      if (error instanceof ScenarioInputError) {
        sendScenarioInputError(sendJson, res, error)
        return
      }
      throw error
    }
  })

  router.post('/api/scenario/report/docx', async (req, res) => {
    try {
      const model = await readJsonBody(req)
      const buffer = await createReportDocx(model)
      sendAttachment(res, '安全场景分析报告.docx', buffer)
    } catch (error) {
      if (error instanceof ScenarioInputError) {
        sendScenarioInputError(sendJson, res, error)
        return
      }
      throw error
    }
  })
}
