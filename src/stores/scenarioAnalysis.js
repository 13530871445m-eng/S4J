import { computed, reactive, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  downloadScenarioReport,
  evaluateScenarioBarrier,
  evaluateScenarioTrace,
  evaluateScenarioWarning,
  fetchScenarioCatalog
} from '@/services/scenarioAnalysisApi.js'

const emptyCatalog = () => ({ supportedAccidentTypes: [], scenarios: [], barriers: [] })
const emptyTraceDraft = () => ({ observedAccidentTypes: [], answers: [] })
const emptyWarningDraft = () => ({
  scenarioId: '',
  context: { equipment: '', operation: '', potentialAccidentTypes: [] },
  elapsedMs: 0,
  sensorSnapshot: []
})
const emptyBarrierDraft = () => ({ potentialAccidentType: '', barrierStates: {} })

export const useScenarioAnalysisStore = defineStore('scenarioAnalysis', () => {
  const activeMode = ref('trace')
  const catalog = ref(emptyCatalog())
  const traceDraft = ref(emptyTraceDraft())
  const traceResult = ref(null)
  const warningDraft = ref(emptyWarningDraft())
  const warningResult = ref(null)
  const barrierDraft = ref(emptyBarrierDraft())
  const barrierResult = ref(null)
  const loading = reactive({ catalog: false, trace: false, warning: false, barrier: false, report: false })
  const error = ref(null)
  const sequences = { catalog: 0, trace: 0, warning: 0, barrier: 0, report: 0 }
  let lastNonForcedWarningAt = null

  const reportModel = computed(() => ({
    generatedAt: new Date().toISOString(),
    trace: traceResult.value,
    warning: warningResult.value,
    barrier: barrierResult.value
  }))
  const hasReportContent = computed(() => Boolean(traceResult.value || warningResult.value || barrierResult.value))

  function runLatest(mode, request, assignResult) {
    const sequence = ++sequences[mode]
    loading[mode] = true
    error.value = null
    return request()
      .then((result) => {
        if (sequences[mode] === sequence) assignResult(result)
        return result
      })
      .catch((requestError) => {
        if (sequences[mode] === sequence) error.value = requestError?.message || String(requestError)
        throw requestError
      })
      .finally(() => {
        if (sequences[mode] === sequence) loading[mode] = false
      })
  }

  function setMode(mode) {
    activeMode.value = mode
  }

  function setTraceTypes(types) {
    traceDraft.value.observedAccidentTypes = [...new Set((types || []).filter(Boolean))]
  }

  function answerTraceQuestion(questionId, answer) {
    const answers = traceDraft.value.answers.filter((item) => item.questionId !== questionId)
    traceDraft.value.answers = [...answers, { questionId, answer }]
  }

  function evaluateTrace() {
    const payload = {
      observedAccidentTypes: [...traceDraft.value.observedAccidentTypes],
      answers: traceDraft.value.answers.map((item) => ({ ...item }))
    }
    return runLatest('trace', () => evaluateScenarioTrace(payload), (result) => { traceResult.value = result })
  }

  function setWarningSnapshot(snapshot = {}) {
    if (Number.isFinite(snapshot.elapsedMs)) warningDraft.value.elapsedMs = snapshot.elapsedMs
    warningDraft.value.sensorSnapshot = [...(snapshot.sensors || snapshot.sensorSnapshot || [])]
  }

  function evaluateWarning({ force = false } = {}) {
    const now = Date.now()
    if (!force && lastNonForcedWarningAt !== null && now - lastNonForcedWarningAt < 900) {
      return Promise.resolve({ throttled: true })
    }
    if (!force) lastNonForcedWarningAt = now
    const payload = {
      scenarioId: warningDraft.value.scenarioId,
      context: { ...warningDraft.value.context, potentialAccidentTypes: [...warningDraft.value.context.potentialAccidentTypes] },
      snapshot: { elapsedMs: warningDraft.value.elapsedMs, sensors: [...warningDraft.value.sensorSnapshot] }
    }
    return runLatest('warning', () => evaluateScenarioWarning(payload), (result) => { warningResult.value = result })
  }

  function setBarrierState(barrierId, state) {
    barrierDraft.value.barrierStates = { ...barrierDraft.value.barrierStates, [barrierId]: state }
  }

  function evaluateBarrier() {
    const payload = {
      potentialAccidentType: barrierDraft.value.potentialAccidentType,
      barrierStates: { ...barrierDraft.value.barrierStates }
    }
    return runLatest('barrier', () => evaluateScenarioBarrier(payload), (result) => { barrierResult.value = result })
  }

  function loadCatalog() {
    return runLatest('catalog', fetchScenarioCatalog, (result) => {
      catalog.value = {
        supportedAccidentTypes: result?.supportedAccidentTypes || [],
        scenarios: result?.scenarios || [],
        barriers: result?.barriers || []
      }
    })
  }

  function downloadReport() {
    return runLatest('report', () => downloadScenarioReport(reportModel.value), () => {})
  }

  function reset() {
    Object.keys(sequences).forEach((mode) => { sequences[mode] += 1 })
    activeMode.value = 'trace'
    catalog.value = emptyCatalog()
    traceDraft.value = emptyTraceDraft()
    traceResult.value = null
    warningDraft.value = emptyWarningDraft()
    warningResult.value = null
    barrierDraft.value = emptyBarrierDraft()
    barrierResult.value = null
    Object.keys(loading).forEach((mode) => { loading[mode] = false })
    lastNonForcedWarningAt = null
    error.value = null
  }

  function resetWarning() {
    sequences.warning += 1
    warningDraft.value = emptyWarningDraft()
    warningResult.value = null
    loading.warning = false
    lastNonForcedWarningAt = null
    error.value = null
  }

  return {
    activeMode, catalog, traceDraft, traceResult, warningDraft, warningResult, barrierDraft, barrierResult, loading, error,
    reportModel, hasReportContent,
    loadCatalog, setMode, setTraceTypes, answerTraceQuestion, evaluateTrace, setWarningSnapshot, evaluateWarning,
    setBarrierState, evaluateBarrier, downloadReport, resetWarning, reset
  }
})
