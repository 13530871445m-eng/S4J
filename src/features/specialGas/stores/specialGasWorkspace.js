import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { waitWithSignal } from '@/services/requestControl.js'
import * as api from '../services/specialGasApi.js'

const POLL_INTERVAL_MS = 800
const MAX_POLLS = 300
const TERMINAL_STATUSES = new Set(['complete', 'partial', 'failed'])

function clonePlain(value) {
  return value == null ? value : JSON.parse(JSON.stringify(value))
}

function tradeoffRankKey(item) {
  const trip = Number.isFinite(Number(item?.tripTimeSeconds)) && item?.tripTimeSeconds !== null ? Number(item.tripTimeSeconds) : null
  const missed = item?.missedTrip ? 1 : 0
  const delay = trip === null ? Number.POSITIVE_INFINITY : Number(item?.shutdownDelayScore ?? trip)
  const combined = Number(((Number(item?.spuriousTripScore) || 0) + (Number(item?.pfdScore) || 0)).toFixed(9))
  return [trip === null ? 1 : 0, missed, delay, combined, Number(item?.pfdScore) || 0, Number(item?.spuriousTripScore) || 0]
}

function compareTradeoff(left, right) {
  const first = tradeoffRankKey(left)
  const second = tradeoffRankKey(right)
  for (let index = 0; index < first.length; index += 1) {
    if (first[index] !== second[index]) return first[index] - second[index]
  }
  return 0
}

export function mergeTradeoff(previous, incoming) {
  if (!previous?.candidates?.length) return incoming
  const rows = new Map(previous.candidates.map((item) => [`${item.voting}|${item.detectorLocation}`, item]))
  for (const item of incoming?.candidates || []) rows.set(`${item.voting}|${item.detectorLocation}`, item)
  const candidates = [...rows.values()]
  const ranked = [...candidates].sort(compareTradeoff)
  return {
    ...previous,
    ...incoming,
    candidates,
    recommended: ranked[0] || previous.recommended || incoming?.recommended || null,
    rescanCount: (previous.rescanCount || 0) + 1
  }
}

export const useSpecialGasWorkspaceStore = defineStore('specialGasWorkspace', () => {
  const step = ref('scenario')
  const catalog = ref({ materials: [], equipment: [], scenarios: [] })
  const draft = ref(null)
  const savedScenario = ref(null)
  const run = ref(null)
  const baselineDraft = ref(null)
  const baselineRun = ref(null)
  const compareDraft = ref(null)
  const compareRun = ref(null)
  const relatedCases = ref([])
  const evidence = ref([])
  const telemetryReplay = ref(null)
  const telemetryStatus = ref('idle')
  const telemetryError = ref('')
  const reportStatus = ref('idle')
  const reportError = ref('')
  const loading = ref(false)
  const error = ref('')
  let controller = null
  let requestId = 0

  const hasResult = computed(() => Boolean(run.value?.result))
  const reportRunId = computed(() => baselineRun.value?.id || run.value?.id || '')

  async function loadCatalog() {
    loading.value = true
    error.value = ''
    try {
      const [materials, equipment, scenarios] = await Promise.all([api.listMaterials(), api.listEquipmentTemplates(), api.listScenarios()])
      catalog.value = { materials: materials?.materials || materials || [], equipment: equipment?.equipment || equipment || [], scenarios: scenarios?.scenarios || scenarios || [] }
      return catalog.value
    } catch (cause) {
      error.value = cause?.message || '目录加载失败'
      throw cause
    } finally { loading.value = false }
  }

  function setDraft(value) { draft.value = value }

  function cloneAsCompare() {
    baselineDraft.value = clonePlain(draft.value)
    baselineRun.value = run.value
    compareDraft.value = clonePlain(draft.value)
    draft.value = clonePlain(compareDraft.value)
    compareRun.value = null
  }

  function exitCompare() {
    const hadBaseline = Boolean(baselineRun.value?.id)
    compareDraft.value = null
    compareRun.value = null
    const latest = run.value
    if (latest?.id && ['complete', 'partial'].includes(latest.status) && latest.result) {
      baselineRun.value = latest
      baselineDraft.value = clonePlain(draft.value)
    } else if (hadBaseline) {
      // A failed compare run must not replace the successful baseline A shown in reports.
      run.value = baselineRun.value
    }
  }

  function applyQuickTweak(path, value) {
    const next = clonePlain(draft.value || {})
    const keys = String(path).split('.')
    let target = next
    while (keys.length > 1) target = target[keys.shift()] ||= {}
    target[keys[0]] = value
    draft.value = next
    if (compareDraft.value) compareDraft.value = clonePlain(next)
  }

  async function saveScenario(payload = draft.value) {
    loading.value = true
    error.value = ''
    try {
      const response = await api.createScenario(payload)
      savedScenario.value = response?.scenario || response
      if (savedScenario.value?.id) {
        const scenarios = (catalog.value.scenarios || []).filter((item) => item.id !== savedScenario.value.id)
        catalog.value = { ...catalog.value, scenarios: [...scenarios, savedScenario.value] }
      }
      return savedScenario.value
    } catch (cause) { error.value = cause?.message || '场景保存失败'; throw cause } finally { loading.value = false }
  }

  async function pollRun(runId, currentRequestId, signal) {
    for (let count = 0; count < MAX_POLLS; count += 1) {
      const response = await api.getAnalysisRun(runId)
      if (currentRequestId !== requestId || signal.aborted) return null
      const nextRun = response?.run || response
      if (nextRun?.id && String(nextRun.id) !== String(runId)) return run.value
      run.value = nextRun
      if (TERMINAL_STATUSES.has(nextRun?.status)) return nextRun
      await waitWithSignal(POLL_INTERVAL_MS, signal)
    }
    throw new Error('特气分析轮询超时')
  }

  async function runAnalysis(scenarioId) {
    controller?.abort()
    controller = new AbortController()
    const currentRequestId = ++requestId
    const signal = controller.signal
    loading.value = true
    error.value = ''
    try {
      const response = await api.startAnalysisRun(scenarioId)
      if (currentRequestId !== requestId || signal.aborted) return null
      run.value = response?.run || response
      const finalRun = await pollRun(run.value.id, currentRequestId, signal)
      if (currentRequestId === requestId && finalRun) {
        run.value = finalRun
        if (compareDraft.value) {
          compareRun.value = finalRun
          if (!baselineRun.value?.id) baselineRun.value = finalRun
        } else {
          baselineRun.value = finalRun
        }
        try {
          const related = await api.listRelatedCases(finalRun.id, 5)
          relatedCases.value = related?.items || related?.cases || []
        } catch {
          relatedCases.value = []
        }
      }
      return finalRun
    } catch (cause) {
      if (cause?.name === 'AbortError' || currentRequestId !== requestId) return null
      error.value = cause?.message || '特气分析失败'
      throw cause
    } finally {
      if (currentRequestId === requestId) loading.value = false
    }
  }

  async function loadExistingRun(runId) {
    if (!runId) return null
    loading.value = true
    error.value = ''
    try {
      const response = await api.getAnalysisRun(runId)
      const nextRun = response?.run || response
      if (!nextRun?.id) throw new Error('特气运行不存在')
      run.value = nextRun
      baselineRun.value = nextRun
      compareDraft.value = null
      compareRun.value = null
      if (nextRun.scenarioId) {
        let listed = catalog.value.scenarios || []
        try {
          listed = (await api.listScenarios())?.scenarios || listed
          catalog.value = { ...catalog.value, scenarios: listed }
        } catch {
          listed = catalog.value.scenarios || []
        }
        const scenario = listed.find((item) => item.id === nextRun.scenarioId) || (savedScenario.value?.id === nextRun.scenarioId ? savedScenario.value : null)
        const restored = scenario?.input?.original || scenario?.input
        if (restored?.materialId) {
          draft.value = clonePlain(restored)
          baselineDraft.value = clonePlain(restored)
        }
      }
      try {
        const related = await api.listRelatedCases(nextRun.id, 5)
        relatedCases.value = related?.items || related?.cases || []
      } catch {
        relatedCases.value = []
      }
      return nextRun
    } catch (cause) {
      error.value = cause?.message || '特气运行加载失败'
      throw cause
    } finally {
      loading.value = false
    }
  }

  async function openEvidence(runId = run.value?.id) {
    if (!runId) return []
    const response = await api.listRunEvidence(runId)
    evidence.value = response?.evidence || response || []
    return evidence.value
  }

  async function validateTelemetryReplay(samples = []) {
    telemetryStatus.value = 'validating'
    telemetryError.value = ''
    try {
      const response = await api.validateTelemetryReplay(samples)
      telemetryReplay.value = response?.replay || response
      telemetryStatus.value = 'valid'
      return telemetryReplay.value
    } catch (cause) {
      telemetryStatus.value = 'invalid'
      telemetryError.value = cause?.message || '遥测回放校验失败'
      throw cause
    }
  }

  async function downloadReport(runId, format = 'docx', sections = null) {
    // Export the same primary run the preview shows (baseline A when a compare case B exists).
    const primaryRunId = runId || baselineRun.value?.id || run.value?.id
    if (!primaryRunId) throw new Error('尚无可导出的分析运行')
    reportStatus.value = 'exporting'
    reportError.value = ''
    try {
      const compareAllowed = !Array.isArray(sections) || sections.includes('compare')
      const extra = {
        compareRunId: compareAllowed && compareRun.value?.id && baselineRun.value?.id && compareRun.value.id !== baselineRun.value.id
          ? compareRun.value.id
          : undefined
      }
      if (Array.isArray(sections)) extra.sections = [...sections]
      const blob = format === 'pdf'
        ? await api.downloadSpecialGasReportPdf(primaryRunId, extra)
        : await api.downloadSpecialGasReport(primaryRunId, extra)
      reportStatus.value = 'exported'
      return blob
    } catch (cause) {
      reportStatus.value = 'failed'
      reportError.value = cause?.message || '报告导出失败'
      throw cause
    }
  }

  async function downloadPdfReport(runId, sections = null) {
    return downloadReport(runId, 'pdf', sections)
  }

  function reset() {
    requestId += 1
    controller?.abort()
    controller = null
    step.value = 'scenario'
    draft.value = null
    savedScenario.value = null
    run.value = null
    baselineDraft.value = null
    baselineRun.value = null
    compareDraft.value = null
    compareRun.value = null
    relatedCases.value = []
    evidence.value = []
    telemetryReplay.value = null
    telemetryStatus.value = 'idle'
    telemetryError.value = ''
    reportStatus.value = 'idle'
    reportError.value = ''
    loading.value = false
    error.value = ''
  }

  return { step, catalog, draft, savedScenario, run, baselineDraft, baselineRun, compareDraft, compareRun, relatedCases, evidence, telemetryReplay, telemetryStatus, telemetryError, reportStatus, reportError, loading, error, hasResult, reportRunId, loadCatalog, setDraft, cloneAsCompare, exitCompare, applyQuickTweak, saveScenario, runAnalysis, pollRun, loadExistingRun, openEvidence, validateTelemetryReplay, downloadReport, downloadPdfReport, reset }
})
