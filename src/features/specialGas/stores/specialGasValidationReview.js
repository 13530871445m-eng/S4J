import { ref } from 'vue'
import { defineStore } from 'pinia'
import * as api from '../services/specialGasValidationApi.js'
export const useSpecialGasValidationReviewStore = defineStore('specialGasValidationReview', () => {
  const projectId = ref('special-gas-cabinet-v1')
  const cases = ref([])
  const selectedCaseId = ref('')
  const packet = ref({})
  const loading = ref(false)
  const saving = ref(false)
  const immutable = ref(false)
  const error = ref('')

  async function loadCases() {
    loading.value = true
    error.value = ''
    try {
      const response = await api.listValidationCases(projectId.value)
      cases.value = response?.cases || response || []
      return cases.value
    } catch (cause) {
      error.value = cause?.message || '验证案例加载失败'
      throw cause
    } finally { loading.value = false }
  }

  async function openCase(caseId) {
    selectedCaseId.value = String(caseId || '')
    loading.value = true
    error.value = ''
    try {
      const response = await api.getValidationCase(projectId.value, selectedCaseId.value)
      packet.value = response?.packet || response || {}
      immutable.value = packet.value?.reviewStatus === 'reviewed'
      return packet.value
    } catch (cause) {
      error.value = cause?.message || '验证案例打开失败'
      throw cause
    } finally { loading.value = false }
  }

  async function submit(decision) {
    if (!packet.value?.caseId) throw Object.assign(new Error('请先选择复核案例'), { code: 'REVIEW_CASE_REQUIRED' })
    if (immutable.value || packet.value.reviewStatus === 'reviewed') throw Object.assign(new Error('复核决定不可覆盖'), { code: 'REVIEW_IMMUTABLE' })
    saving.value = true
    error.value = ''
    try {
      const response = await api.submitValidationReview(projectId.value, { ...decision, caseId: packet.value.caseId })
      packet.value = { ...packet.value, reviewStatus: 'reviewed', userDecision: response?.decision || response }
      immutable.value = true
      return packet.value
    } catch (cause) {
      if (cause?.code === 'REVIEW_IMMUTABLE') immutable.value = true
      error.value = cause?.message || '验证复核提交失败'
      throw cause
    } finally { saving.value = false }
  }

  async function freezeProject() { return api.freezeValidationProject(projectId.value) }
  async function startValidationRun() { return api.startValidationRun(projectId.value) }
  async function loadLatestReport() { return api.getLatestValidationReport(projectId.value) }

  function reset() {
    cases.value = []; selectedCaseId.value = ''; packet.value = {}; loading.value = false; saving.value = false; immutable.value = false; error.value = ''
  }
  return { projectId, cases, selectedCaseId, packet, loading, saving, immutable, error, loadCases, openCase, submit, freezeProject, startValidationRun, loadLatestReport, reset }
})
