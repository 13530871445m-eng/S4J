import { computed, reactive, ref } from 'vue'
import { defineStore } from 'pinia'
import {
  getValidationReviewPacket,
  listValidationProjects,
  listValidationReviewCases,
  saveValidationReviewDecision
} from '@/services/validationApi.js'

const emptyDecision = () => ({ decision: '', rationale: '', mergeNotes: '', mergeAnnotationText: '' })
const clonePlain = (value) => JSON.parse(JSON.stringify(value))

function normalizeMergedAnnotation(round = {}) {
  return {
    informationSufficient: round.informationSufficient !== false,
    insufficiencyReason: round.insufficiencyReason || '',
    retrievalJudgments: clonePlain(round.retrievalJudgments || []),
    trace: {
      nodes: clonePlain(round.trace?.nodes || []),
      edges: clonePlain(round.trace?.edges || [])
    }
  }
}

function parseMergedAnnotation(text) {
  if (!String(text || '').trim()) return { error: '合并决定必须先生成完整的结构化标注。', value: null }
  let value
  try {
    value = JSON.parse(text)
  } catch {
    return { error: '合并标注必须是有效 JSON。', value: null }
  }
  if (!value || !Array.isArray(value.retrievalJudgments) || !Array.isArray(value.trace?.nodes) || !Array.isArray(value.trace?.edges)) {
    return { error: '合并标注必须包含完整的相关度判断、溯源节点和因果边。', value: null }
  }
  return { error: '', value }
}

export const useValidationReviewStore = defineStore('validationReview', () => {
  const projects = ref([])
  const activeProjectId = ref('')
  const reviewCases = ref([])
  const activeCaseId = ref('')
  const packet = ref(null)
  const notice = ref('')
  const loading = reactive({ projects: false, cases: false, packet: false, saving: false })
  const error = ref('')
  const decisionDraft = reactive(emptyDecision())
  let packetSequence = 0

  const activeProject = computed(() => projects.value.find((item) => item.id === activeProjectId.value) || null)
  const activeCaseIndex = computed(() => reviewCases.value.findIndex((item) => item.caseId === activeCaseId.value))
  const activeCase = computed(() => reviewCases.value[activeCaseIndex.value] || null)
  const progress = computed(() => {
    const total = reviewCases.value.length
    const reviewed = reviewCases.value.filter((item) => item.reviewed).length
    return { reviewed, total, remaining: Math.max(0, total - reviewed) }
  })
  const mergeAnnotation = computed(() => parseMergedAnnotation(decisionDraft.mergeAnnotationText))
  const mergeAnnotationError = computed(() => decisionDraft.decision === 'merge' ? mergeAnnotation.value.error : '')
  const canSubmit = computed(() => Boolean(
    packet.value &&
    !packet.value.reviewDecision &&
    decisionDraft.decision &&
    decisionDraft.rationale.trim() &&
    (decisionDraft.decision !== 'merge' || decisionDraft.mergeNotes.trim()) &&
    (decisionDraft.decision !== 'merge' || !mergeAnnotationError.value) &&
    !loading.saving
  ))

  function replaceDecisionDraft(value = {}) {
    Object.assign(decisionDraft, emptyDecision(), {
      decision: value.decision || '',
      rationale: value.rationale || '',
      mergeNotes: value.mergedAnnotation?.reviewNotes || '',
      mergeAnnotationText: value.mergedAnnotation ? JSON.stringify(value.mergedAnnotation, null, 2) : ''
    })
  }

  function setMergeBase(roundKey) {
    const round = roundKey === 'b' ? packet.value?.roundB : packet.value?.roundA
    decisionDraft.mergeAnnotationText = JSON.stringify(normalizeMergedAnnotation(round || {}), null, 2)
  }

  function setMergedAnnotation(value) {
    decisionDraft.mergeAnnotationText = JSON.stringify(normalizeMergedAnnotation(value || {}), null, 2)
  }

  async function loadCase(caseId) {
    const projectId = activeProjectId.value
    if (!projectId || !caseId) {
      activeCaseId.value = ''
      packet.value = null
      replaceDecisionDraft()
      return null
    }
    const sequence = ++packetSequence
    activeCaseId.value = caseId
    loading.packet = true
    error.value = ''
    try {
      const result = await getValidationReviewPacket(projectId, caseId)
      if (sequence !== packetSequence) return result?.packet || null
      packet.value = result?.packet || null
      notice.value = result?.notice || ''
      replaceDecisionDraft(packet.value?.reviewDecision || {})
      return packet.value
    } catch (cause) {
      if (sequence === packetSequence) error.value = cause?.message || '复核案例读取失败。'
      throw cause
    } finally {
      if (sequence === packetSequence) loading.packet = false
    }
  }

  async function loadReviewCases(projectId = activeProjectId.value) {
    activeProjectId.value = projectId || ''
    reviewCases.value = []
    packet.value = null
    activeCaseId.value = ''
    replaceDecisionDraft()
    if (!activeProjectId.value) return []
    loading.cases = true
    error.value = ''
    try {
      const result = await listValidationReviewCases(activeProjectId.value)
      reviewCases.value = Array.isArray(result?.items) ? result.items : []
      const first = reviewCases.value[0]?.caseId || ''
      if (first) await loadCase(first)
      return reviewCases.value
    } catch (cause) {
      error.value = cause?.message || '复核案例列表读取失败。'
      throw cause
    } finally {
      loading.cases = false
    }
  }

  async function loadProjects() {
    loading.projects = true
    error.value = ''
    try {
      const result = await listValidationProjects()
      projects.value = Array.isArray(result?.items) ? result.items : []
      const preferred = projects.value.some((item) => item.id === activeProjectId.value)
        ? activeProjectId.value
        : projects.value[0]?.id || ''
      await loadReviewCases(preferred)
      return projects.value
    } catch (cause) {
      error.value = cause?.message || '验证项目读取失败。'
      throw cause
    } finally {
      loading.projects = false
    }
  }

  function selectProject(projectId) {
    if (projectId === activeProjectId.value) return Promise.resolve(reviewCases.value)
    return loadReviewCases(projectId)
  }

  async function moveCase(offset) {
    if (reviewCases.value.length === 0) return null
    const index = activeCaseIndex.value < 0 ? 0 : activeCaseIndex.value
    const nextIndex = Math.max(0, Math.min(reviewCases.value.length - 1, index + Number(offset || 0)))
    if (nextIndex === index && activeCaseId.value) return packet.value
    return loadCase(reviewCases.value[nextIndex].caseId)
  }

  async function submitDecision() {
    if (!canSubmit.value) {
      const message = decisionDraft.decision === 'merge' && mergeAnnotationError.value
        ? mergeAnnotationError.value
        : decisionDraft.decision === 'merge' && !decisionDraft.mergeNotes.trim()
          ? '合并决定必须填写合并标注说明。'
          : '请选择复核决定并填写复核理由。'
      error.value = message
      throw new Error(message)
    }
    loading.saving = true
    error.value = ''
    const payload = {
      caseId: activeCaseId.value,
      decision: decisionDraft.decision,
      rationale: decisionDraft.rationale.trim(),
      ...(decisionDraft.decision === 'merge'
        ? { mergedAnnotation: { ...mergeAnnotation.value.value, reviewNotes: decisionDraft.mergeNotes.trim() } }
        : {})
    }
    try {
      await saveValidationReviewDecision(activeProjectId.value, payload)
      const item = reviewCases.value.find((entry) => entry.caseId === activeCaseId.value)
      if (item) item.reviewed = true
      return await loadCase(activeCaseId.value)
    } catch (cause) {
      error.value = cause?.message || '复核决定保存失败。'
      throw cause
    } finally {
      loading.saving = false
    }
  }

  function reset() {
    packetSequence += 1
    projects.value = []
    activeProjectId.value = ''
    reviewCases.value = []
    activeCaseId.value = ''
    packet.value = null
    notice.value = ''
    error.value = ''
    Object.keys(loading).forEach((key) => { loading[key] = false })
    replaceDecisionDraft()
  }

  return {
    projects, activeProjectId, reviewCases, activeCaseId, packet, notice, loading, error, decisionDraft,
    activeProject, activeCaseIndex, activeCase, progress, mergeAnnotation, mergeAnnotationError, canSubmit,
    loadProjects, loadReviewCases, loadCase, selectProject, moveCase, setMergeBase, setMergedAnnotation, submitDecision, reset
  }
})

export { normalizeMergedAnnotation, parseMergedAnnotation }
