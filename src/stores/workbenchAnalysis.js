import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { pollWorkbenchAnalysis, startWorkbenchAnalysis } from '@/services/workbenchApi.js'

export function isCompleteWorkbenchBundle(bundle) {
  return Boolean(
    bundle?.accident &&
    bundle?.analysis &&
    bundle?.warning &&
    bundle?.trace &&
    bundle?.prediction &&
    bundle?.occurrenceRisk &&
    Array.isArray(bundle?.limitations)
  )
}

export const useWorkbenchAnalysis = defineStore('workbenchAnalysis', () => {
  const selectedAccidentId = ref(null)
  const bundle = ref(null)
  const loading = ref(false)
  const error = ref(null)
  const deepStatus = ref('idle')
  const fallback = ref(false)
  const resultStatus = ref('idle')
  const limitations = ref([])

  const analysis = computed(() => bundle.value?.analysis || null)
  const warning = computed(() => bundle.value?.warning || null)
  const trace = computed(() => bundle.value?.trace || null)
  const prediction = computed(() => bundle.value?.prediction || null)
  const occurrenceRisk = computed(() => bundle.value?.occurrenceRisk || null)
  const moduleStatuses = computed(() => ({
    analysis: analysis.value?.status || 'idle',
    warning: warning.value?.status || 'idle',
    trace: trace.value?.status || 'idle',
    prediction: prediction.value?.status || 'idle',
    occurrenceRisk: occurrenceRisk.value?.status || 'idle'
  }))

  let controller = null
  let requestId = 0
  let deepPromise = null

  function commitBundle(nextBundle) {
    if (!isCompleteWorkbenchBundle(nextBundle)) throw new Error('分析包不完整，已拒绝更新结果面板。')
    bundle.value = nextBundle
    deepStatus.value = nextBundle.deepVerification?.status || 'pending'
    fallback.value = Boolean(nextBundle.meta?.fallback || deepStatus.value === 'fallback')
    resultStatus.value = nextBundle.meta?.resultStatus || nextBundle.analysis?.status || 'research'
    limitations.value = [...nextBundle.limitations]
    loading.value = false
  }

  function startDeepPolling(accidentId, currentRequestId, signal) {
    deepStatus.value = 'pending'
    deepPromise = pollWorkbenchAnalysis(accidentId, {
      signal,
      onUpdate: (result) => {
        if (currentRequestId !== requestId || signal.aborted) return
        if (result.bundle && isCompleteWorkbenchBundle(result.bundle)) {
          commitBundle(result.bundle)
          return
        }
        if (result.status === 'failed') deepStatus.value = bundle.value ? 'fallback' : 'failed'
        else if (result.status && result.status !== 'pending') deepStatus.value = result.status
      }
    })
      .then((result) => {
        if (currentRequestId !== requestId || signal.aborted) return result
        if (result.bundle) commitBundle(result.bundle)
        if (result.status === 'failed') throw new Error(result.message || '分析任务失败。')
        return result
      })
      .catch((cause) => {
        if (cause?.name === 'AbortError' || currentRequestId !== requestId) return null
        error.value = cause?.message || '深度校验失败'
        deepStatus.value = bundle.value ? 'fallback' : 'failed'
        fallback.value = Boolean(bundle.value)
        throw cause
      })
    deepPromise.catch(() => {})
    return deepPromise
  }

  async function analyzeAccident(accidentId, options = {}) {
    controller?.abort()
    controller = new AbortController()
    const signal = controller.signal
    const currentRequestId = ++requestId
    const nextAccidentId = String(accidentId)
    const sameAccident = bundle.value?.accident?.id === nextAccidentId
    selectedAccidentId.value = nextAccidentId
    if (!sameAccident) {
      bundle.value = null
      limitations.value = []
    }
    loading.value = true
    error.value = null
    deepStatus.value = 'pending'
    fallback.value = false
    resultStatus.value = sameAccident ? resultStatus.value : 'pending'
    deepPromise = null

    try {
      const result = await startWorkbenchAnalysis(selectedAccidentId.value, { signal })
      if (currentRequestId !== requestId || signal.aborted) return null

      if (result.bundle) commitBundle(result.bundle)
      if (result.status === 'ready' || result.status === 'fallback') {
        deepStatus.value = result.bundle?.deepVerification?.status || result.status
        return result
      }

      startDeepPolling(selectedAccidentId.value, currentRequestId, signal)
      return result
    } catch (cause) {
      if (cause?.name === 'AbortError' || currentRequestId !== requestId) return null
      if (String(cause?.message || '').includes('无法连接工作台后端') && options.fallbackAccident) {
        const { buildWorkbenchFallbackBundle } = await import('@/services/fallback/workbenchFallback.js')
        if (currentRequestId !== requestId || signal.aborted) return null
        const fallbackBundle = buildWorkbenchFallbackBundle(options.fallbackAccident)
        commitBundle(fallbackBundle)
        error.value = null
        return { status: 'fallback', bundle: fallbackBundle }
      }
      error.value = cause?.message || '事故分析失败'
      loading.value = false
      deepStatus.value = 'failed'
      throw cause
    }
  }

  function waitForDeepVerification() {
    return deepPromise || Promise.resolve(null)
  }

  function cancel() {
    requestId += 1
    controller?.abort()
    controller = null
    loading.value = false
  }

  function reset() {
    cancel()
    selectedAccidentId.value = null
    bundle.value = null
    error.value = null
    deepStatus.value = 'idle'
    fallback.value = false
    resultStatus.value = 'idle'
    limitations.value = []
    deepPromise = null
  }

  return {
    selectedAccidentId,
    bundle,
    loading,
    error,
    deepStatus,
    fallback,
    resultStatus,
    limitations,
    analysis,
    warning,
    trace,
    prediction,
    occurrenceRisk,
    moduleStatuses,
    analyzeAccident,
    waitForDeepVerification,
    cancel,
    reset
  }
})
