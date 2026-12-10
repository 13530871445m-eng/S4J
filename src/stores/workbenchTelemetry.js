import { ref } from 'vue'
import { defineStore } from 'pinia'
import {
  acknowledgeWarning,
  addWarningAction,
  fetchTelemetryCapabilities,
  fetchTelemetryHistory,
  fetchTelemetrySnapshot,
  fetchWarningEvents
} from '@/services/workbenchApi.js'

function connectionStateFor(quality) {
  if (quality === 'stale') return 'stale'
  if (quality === 'invalid') return 'error'
  return 'online'
}

export const useWorkbenchTelemetry = defineStore('workbenchTelemetry', () => {
  const capabilities = ref({ providers: [], sourceTypes: [] })
  const selectedScenarioId = ref('normal')
  const snapshot = ref(null)
  const history = ref([])
  const warnings = ref([])
  const transitions = ref([])
  const limitations = ref([])
  const connectionState = ref('offline')
  const loading = ref(false)
  const error = ref(null)
  const lastUpdatedAt = ref(null)
  const simulationTick = ref(0)
  const playbackState = ref('stopped')
  const simulationError = ref(null)

  let snapshotController = null
  let historyController = null
  let warningsController = null
  let playbackTimer = null
  let advanceInFlight = false
  let requestId = 0

  function stopPlayback(state = 'stopped') {
    if (playbackTimer) clearInterval(playbackTimer)
    playbackTimer = null
    playbackState.value = state
  }

  function filterScenarioItems(items, scenarioId) {
    const target = String(scenarioId || '')
    if (!target) return items
    return (Array.isArray(items) ? items : []).filter((item) => {
      const sourceType = item?.sourceType || item?.snapshot?.sourceType
      if (sourceType !== 'simulation') return true
      const itemScenarioId = item?.scenarioId || item?.snapshot?.scenarioId
      return String(itemScenarioId || '') === target
    })
  }

  async function loadCapabilities(options = {}) {
    const result = await fetchTelemetryCapabilities(options)
    capabilities.value = result || { providers: [], sourceTypes: [] }
    return result
  }

  async function refreshSnapshot(query = {}) {
    snapshotController?.abort()
    snapshotController = new AbortController()
    const currentRequestId = ++requestId
    loading.value = true
    error.value = null
    try {
      const result = await fetchTelemetrySnapshot(query, { signal: snapshotController.signal })
      if (currentRequestId !== requestId) return null
      const nextSnapshot = result?.snapshot || result || null
      snapshot.value = nextSnapshot
      if (nextSnapshot?.sourceType === 'simulation' && nextSnapshot?.scenarioId) {
        selectedScenarioId.value = String(nextSnapshot.scenarioId)
        const requestedTick = Number(query?.tick)
        if (Number.isFinite(requestedTick)) simulationTick.value = Math.max(0, requestedTick)
      }
      transitions.value = Array.isArray(result?.transitions) ? result.transitions : []
      warnings.value = Array.isArray(result?.warnings) ? result.warnings : warnings.value
      limitations.value = Array.isArray(result?.limitations) ? result.limitations : []
      connectionState.value = connectionStateFor(result?.quality || nextSnapshot?.quality)
      lastUpdatedAt.value = nextSnapshot?.timestamp || new Date().toISOString()
      return result
    } catch (cause) {
      if (cause?.name === 'AbortError') return null
      if (currentRequestId === requestId) {
        error.value = cause?.message || '监测快照读取失败'
        connectionState.value = snapshot.value ? 'stale' : 'offline'
      }
      throw cause
    } finally {
      if (currentRequestId === requestId) loading.value = false
    }
  }

  async function loadHistory(query = {}) {
    historyController?.abort()
    historyController = new AbortController()
    try {
      const result = await fetchTelemetryHistory(query, { signal: historyController.signal })
      history.value = filterScenarioItems(result?.items, query.scenarioId)
      return result
    } catch (cause) {
      if (cause?.name === 'AbortError') return null
      error.value = cause?.message || '监测历史读取失败'
      throw cause
    }
  }

  async function loadWarnings(query = {}) {
    warningsController?.abort()
    warningsController = new AbortController()
    try {
      const result = await fetchWarningEvents(query, { signal: warningsController.signal })
      const items = Array.isArray(result?.events) ? result.events : (Array.isArray(result?.items) ? result.items : [])
      warnings.value = filterScenarioItems(items, query.scenarioId)
      return result
    } catch (cause) {
      if (cause?.name === 'AbortError') return null
      error.value = cause?.message || '预警事件读取失败'
      throw cause
    }
  }

  async function acknowledge(eventId, note = '') {
    const result = await acknowledgeWarning(eventId, note)
    if (result?.event) {
      const index = warnings.value.findIndex((event) => String(event.id) === String(eventId))
      if (index >= 0) warnings.value.splice(index, 1, result.event)
    }
    return result
  }

  async function selectScenario(scenarioId) {
    const nextScenarioId = String(scenarioId || 'normal')
    stopPlayback('stopped')
    selectedScenarioId.value = nextScenarioId
    simulationTick.value = 0
    simulationError.value = null
    warnings.value = []
    transitions.value = []
    const result = await refreshSnapshot({ sourceType: 'simulation', scenarioId: nextScenarioId, tick: 0 })
    await Promise.all([
      loadHistory({ scenarioId: nextScenarioId }),
      loadWarnings({ scenarioId: nextScenarioId })
    ])
    return result
  }

  async function advanceSimulation() {
    if (advanceInFlight) return null
    advanceInFlight = true
    simulationError.value = null
    const scenarioId = selectedScenarioId.value || 'normal'
    const nextTick = simulationTick.value + 1
    try {
      const result = await refreshSnapshot({ sourceType: 'simulation', scenarioId, tick: nextTick })
      await Promise.all([
        loadHistory({ scenarioId }),
        loadWarnings({ scenarioId })
      ])
      return result
    } catch (cause) {
      simulationError.value = cause?.message || '仿真快照读取失败。'
      stopPlayback('paused')
      throw cause
    } finally {
      advanceInFlight = false
    }
  }

  async function playSimulation() {
    if (playbackState.value === 'playing') return null
    simulationError.value = null
    playbackState.value = 'playing'
    try {
      const result = await advanceSimulation()
      if (playbackState.value !== 'playing') return result
      if (playbackTimer) clearInterval(playbackTimer)
      playbackTimer = setInterval(() => {
        advanceSimulation().catch(() => {})
      }, 1000)
      return result
    } catch (cause) {
      stopPlayback('paused')
      throw cause
    }
  }

  function pauseSimulation() {
    stopPlayback('paused')
  }

  async function resetSimulation() {
    const scenarioId = selectedScenarioId.value || 'normal'
    return selectScenario(scenarioId)
  }

  async function recordAction(eventId, action = {}) {
    return addWarningAction(eventId, action)
  }

  function reset() {
    requestId += 1
    stopPlayback('stopped')
    advanceInFlight = false
    snapshotController?.abort()
    historyController?.abort()
    warningsController?.abort()
    snapshotController = null
    historyController = null
    warningsController = null
    capabilities.value = { providers: [], sourceTypes: [] }
    selectedScenarioId.value = 'normal'
    snapshot.value = null
    history.value = []
    warnings.value = []
    transitions.value = []
    limitations.value = []
    connectionState.value = 'offline'
    loading.value = false
    error.value = null
    lastUpdatedAt.value = null
    simulationTick.value = 0
    playbackState.value = 'stopped'
    simulationError.value = null
  }

  return {
    capabilities,
    selectedScenarioId,
    snapshot,
    history,
    warnings,
    transitions,
    limitations,
    connectionState,
    loading,
    error,
    lastUpdatedAt,
    simulationTick,
    playbackState,
    simulationError,
    loadCapabilities,
    refreshSnapshot,
    loadHistory,
    loadWarnings,
    selectScenario,
    advanceSimulation,
    playSimulation,
    pauseSimulation,
    resetSimulation,
    acknowledge,
    recordAction,
    reset
  }
})
