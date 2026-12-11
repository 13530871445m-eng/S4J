import { ref } from 'vue'
import { defineStore } from 'pinia'
import { fetchWorkbenchAccidents, fetchWorkbenchOverview } from '@/services/workbenchApi.js'

export const useWorkbenchOverview = defineStore('workbenchOverview', () => {
  const groups = ref([])
  const accidents = ref([])
  const filters = ref({ accidentType: '', equipment: '', from: '', to: '', riskLevel: '' })
  const selectedAccidentType = ref('')
  const selectedAccidentId = ref(null)
  const nextCursor = ref(null)
  const total = ref(0)
  const loadingOverview = ref(false)
  const loadingList = ref(false)
  const error = ref(null)
  const meta = ref({})
  const historicalRisk = ref(null)

  let overviewController = null
  let listController = null
  let overviewRequestId = 0
  let listRequestId = 0
  let loadedFilterKey = ''

  function filterKey(value = {}) {
    return JSON.stringify({
      accidentType: value.accidentType || '',
      equipment: value.equipment || '',
      from: value.from || '',
      to: value.to || '',
      riskLevel: value.riskLevel || ''
    })
  }

  async function loadOverview(nextFilters = filters.value, options = {}) {
    const merged = { ...filters.value, ...nextFilters }
    const key = filterKey(merged)
    if (!options.force && groups.value.length > 0 && historicalRisk.value && loadedFilterKey === key) {
      filters.value = merged
      return { groups: groups.value, historicalRisk: historicalRisk.value, meta: meta.value }
    }
    overviewController?.abort()
    overviewController = new AbortController()
    const requestId = ++overviewRequestId
    filters.value = merged
    loadingOverview.value = true
    error.value = null
    try {
      const result = await fetchWorkbenchOverview(filters.value, { signal: overviewController.signal })
      if (requestId !== overviewRequestId) return null
      groups.value = Array.isArray(result.groups) ? result.groups : []
      historicalRisk.value = result.historicalRisk || null
      meta.value = result.meta || {}
      loadedFilterKey = key
      return result
    } catch (cause) {
      if (cause?.name === 'AbortError') return null
      if (requestId === overviewRequestId) error.value = cause?.message || '总览加载失败'
      throw cause
    } finally {
      if (requestId === overviewRequestId) loadingOverview.value = false
    }
  }

  async function loadAccidents({ append = false } = {}) {
    listController?.abort()
    listController = new AbortController()
    const requestId = ++listRequestId
    loadingList.value = true
    error.value = null
    const query = {
      ...filters.value,
      accidentType: selectedAccidentType.value || filters.value.accidentType,
      limit: 50,
      cursor: append ? nextCursor.value : undefined
    }
    try {
      const result = await fetchWorkbenchAccidents(query, { signal: listController.signal })
      if (requestId !== listRequestId) return null
      const items = Array.isArray(result.items) ? result.items : []
      accidents.value = append ? [...accidents.value, ...items] : items
      nextCursor.value = result.nextCursor ?? null
      total.value = Number(result.total) || accidents.value.length
      meta.value = result.meta || meta.value
      return result
    } catch (cause) {
      if (cause?.name === 'AbortError') return null
      if (requestId === listRequestId) error.value = cause?.message || '事故列表加载失败'
      throw cause
    } finally {
      if (requestId === listRequestId) loadingList.value = false
    }
  }

  async function selectAccidentType(accidentType) {
    selectedAccidentType.value = String(accidentType ?? '')
    selectedAccidentId.value = null
    accidents.value = []
    nextCursor.value = null
    return loadAccidents()
  }

  function selectAccident(accidentId) {
    selectedAccidentId.value = accidentId == null ? null : String(accidentId)
    return selectedAccidentId.value
  }

  function backToOverview() {
    listController?.abort()
    selectedAccidentType.value = ''
    selectedAccidentId.value = null
    accidents.value = []
    nextCursor.value = null
    total.value = 0
  }

  function dispose() {
    overviewController?.abort()
    listController?.abort()
  }

  return {
    groups,
    accidents,
    filters,
    selectedAccidentType,
    selectedAccidentId,
    nextCursor,
    total,
    loadingOverview,
    loadingList,
    error,
    meta,
    historicalRisk,
    loadOverview,
    loadAccidents,
    loadMore: () => nextCursor.value ? loadAccidents({ append: true }) : Promise.resolve(null),
    selectAccidentType,
    selectAccident,
    backToOverview,
    dispose
  }
})
