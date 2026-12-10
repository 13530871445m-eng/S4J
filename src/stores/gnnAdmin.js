import { defineStore } from 'pinia'
import { ref } from 'vue'
import { fetchGnnDependencies, fetchGnnRun, fetchGnnRuns, startGnnTraining } from '@/services/backendApi.js'

export const useGnnAdminStore = defineStore('gnnAdmin', () => {
  const dependencyStatus = ref(null)
  const runs = ref([])
  const run = ref(null)
  const loading = ref(false)
  const error = ref('')

  async function loadDependencies() {
    dependencyStatus.value = await fetchGnnDependencies()
    return dependencyStatus.value
  }

  async function loadRuns() {
    const response = await fetchGnnRuns()
    runs.value = Array.isArray(response?.items) ? response.items : []
    return runs.value
  }

  async function load() {
    loading.value = true
    error.value = ''
    try {
      await Promise.all([loadDependencies(), loadRuns()])
      return { dependencyStatus: dependencyStatus.value, runs: runs.value }
    } catch (cause) {
      error.value = cause?.message || '刷新 GNN 状态失败'
      throw cause
    } finally {
      loading.value = false
    }
  }

  async function loadRun(runId) {
    loading.value = true
    error.value = ''
    try {
      const response = await fetchGnnRun(runId)
      run.value = response?.run || response
      return run.value
    } catch (cause) {
      error.value = cause?.message || '获取任务详情失败'
      throw cause
    } finally {
      loading.value = false
    }
  }

  async function start(payload = {}) {
    loading.value = true
    error.value = ''
    try {
      run.value = await startGnnTraining(payload)
      await loadRuns()
      return run.value
    } catch (cause) {
      error.value = cause?.message || '启动 GNN 训练失败'
      throw cause
    } finally {
      loading.value = false
    }
  }

  return { dependencyStatus, runs, run, loading, error, loadDependencies, loadRuns, load, loadRun, start }
})
