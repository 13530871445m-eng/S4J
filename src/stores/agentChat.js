import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  listAgentSessions,
  createAgentSession,
  updateAgentSession,
  deleteAgentSession,
  listAgentMessages,
  sendAgentMessage,
  cancelAgentRun,
  confirmAgentTool,
  subscribeAgentRun
} from '@/services/agentApi.js'

const TERMINAL_TYPES = new Set(['run_completed', 'run_failed', 'run_cancelled'])

// Phase 4 前端白名单：与后端 uiIntentRegistry 保持一致，仅渲染已登记的制品类型与 UI intent。
const ARTIFACT_KIND_WHITELIST = new Set(['report', 'chart-data', 'table', 'ui-payload'])
const UI_INTENT_WHITELIST = new Set([
  'artifact.report',
  'artifact.graph',
  'artifact.table',
  'workbench.dispatch',
  'special_gas.action'
])

function emptyRun(id) {
  return {
    id,
    status: 'received',
    planSummary: '',
    tools: [],
    answer: '',
    claims: [],
    trustAssessment: null,
    limitations: [],
    confirmations: [],
    artifacts: [],
    uiIntents: [],
    lastSequence: 0
  }
}

function emptyTool(callId) {
  return {
    callId: callId || '',
    toolName: '',
    status: '等待中',
    elapsedMs: null,
    limitations: [],
    modelStatus: null,
    retried: false
  }
}

function findToolIndex(tools, callId) {
  if (!callId) return -1
  for (let i = 0; i < tools.length; i++) {
    if (tools[i].callId === callId) return i
  }
  return -1
}

export const useAgentChat = defineStore('agentChat', () => {
  const sessions = ref([])
  const activeSessionId = ref(null)
  const messagesBySession = ref({})
  const runsById = ref({})
  const activeRunId = ref(null)
  const eventCursorByRun = ref({})
  const confirmations = ref([])
  const artifacts = ref([])
  const loading = ref(false)
  const error = ref(null)

  let activeSubscription = null
  let sessionEpoch = 0
  const terminalRunStatuses = new Set(['completed', 'partial', 'failed', 'cancelled'])

  function ensureMessages(sessionId) {
    if (!messagesBySession.value[sessionId]) {
      messagesBySession.value[sessionId] = []
    }
    return messagesBySession.value[sessionId]
  }

  function ensureRun(runId) {
    if (!runsById.value[runId]) {
      runsById.value[runId] = emptyRun(runId)
    }
    return runsById.value[runId]
  }

  async function loadSessions() {
    loading.value = true
    error.value = null
    try {
      const data = await listAgentSessions()
      sessions.value = Array.isArray(data) ? data : (data?.items || [])
    } catch (err) {
      error.value = err?.message || '加载会话列表失败'
    } finally {
      loading.value = false
    }
  }

  async function openSession(sessionId) {
    if (activeSessionId.value === sessionId) return
    const epoch = ++sessionEpoch
    closeSubscription()
    activeSessionId.value = sessionId
    activeRunId.value = null
    ensureMessages(sessionId)
    try {
      const loaded = await listAgentMessages(sessionId)
      if (epoch !== sessionEpoch || activeSessionId.value !== sessionId) return
      messagesBySession.value[sessionId] = Array.isArray(loaded) ? loaded : []
      recoverLatestRun(sessionId)
    } catch (err) {
      if (epoch === sessionEpoch) error.value = err?.message || '加载消息失败'
    }
  }

  function messageRunId(message) {
    return message?.runId || message?.content?.runId || null
  }

  function messageRunStatus(message) {
    return message?.runStatus || message?.content?.runStatus || null
  }

  function recoverLatestRun(sessionId) {
    if (activeSessionId.value !== sessionId) return
    const msgs = messagesBySession.value[sessionId] || []
    for (let i = msgs.length - 1; i >= 0; i--) {
      const runId = messageRunId(msgs[i])
      if (msgs[i].role !== 'assistant' || !runId) continue
      if (terminalRunStatuses.has(messageRunStatus(msgs[i]))) return
      ensureRun(runId)
      activeRunId.value = runId
      activeSubscription = subscribeAgentRun(runId, {
        afterSequence: 0,
        onEvent: (event) => applyEvent(runId, event)
      })
      return
    }
  }

  async function newSession(payload = {}) {
    loading.value = true
    error.value = null
    try {
      const session = await createAgentSession(payload)
      sessions.value.unshift(session)
      activeSessionId.value = session.id
      ensureMessages(session.id)
      activeRunId.value = null
      return session
    } catch (err) {
      error.value = err?.message || '创建会话失败'
      return null
    } finally {
      loading.value = false
    }
  }

  async function renameSession(sessionId, title) {
    try {
      const updated = await updateAgentSession(sessionId, { title })
      const idx = sessions.value.findIndex((s) => s.id === sessionId)
      if (idx >= 0) sessions.value[idx] = updated
      return updated
    } catch (err) {
      error.value = err?.message || '重命名会话失败'
      return null
    }
  }

  async function removeSession(sessionId) {
    try {
      await deleteAgentSession(sessionId)
      sessions.value = sessions.value.filter((s) => s.id !== sessionId)
      if (messagesBySession.value[sessionId]) {
        delete messagesBySession.value[sessionId]
      }
      if (activeSessionId.value === sessionId) {
        activeSessionId.value = null
        closeSubscription()
      }
    } catch (err) {
      error.value = err?.message || '删除会话失败'
    }
  }

  async function sendMessage(payload = {}) {
    const sessionId = activeSessionId.value
    if (!sessionId) {
      error.value = '没有活跃会话'
      return null
    }
    error.value = null
    const epoch = sessionEpoch
    const messages = ensureMessages(sessionId)
    const pendingId = `pending-${Date.now()}`

    messages.push({
      id: pendingId,
      sessionId,
      role: 'user',
      content: { text: payload.text || '', accidentId: payload.accidentId }
    })

    try {
      const result = await sendAgentMessage(sessionId, payload)
      if (epoch !== sessionEpoch || activeSessionId.value !== sessionId) return result
      const runId = result.runId
      ensureRun(runId)
      subscribeRun(runId, 0)
      activeRunId.value = runId
      return result
    } catch (err) {
      const pendingIndex = messages.findIndex((message) => message.id === pendingId)
      if (pendingIndex >= 0) messages.splice(pendingIndex, 1)
      error.value = err?.message || '发送消息失败'
      return null
    }
  }

  function subscribeRun(runId, afterSequence = 0) {
    closeSubscription()
    const cursor = eventCursorByRun.value[runId] || afterSequence
    activeSubscription = subscribeAgentRun(runId, {
      afterSequence: cursor,
      onEvent: (event) => applyEvent(runId, event)
    })
  }

  function applyEvent(runId, event) {
    const run = ensureRun(runId)
    const sequence = Number(event?.sequence) || 0
    if (sequence <= run.lastSequence) return
    run.lastSequence = sequence
    eventCursorByRun.value[runId] = sequence

    const type = event?.type
    switch (type) {
      case 'run_started':
        run.status = 'routing'
        break
      case 'plan_summary':
        run.planSummary = event.planSummary || event.payload?.planSummary || ''
        break
      case 'tool_started': {
        const idx = findToolIndex(run.tools, event.callId)
        if (idx >= 0) {
          run.tools[idx].status = '执行中'
          run.tools[idx].toolName = event.toolName || run.tools[idx].toolName
        } else {
          const tool = emptyTool(event.callId)
          tool.toolName = event.toolName || ''
          tool.status = '执行中'
          run.tools.push(tool)
        }
        break
      }
      case 'tool_progress': {
        const idx = findToolIndex(run.tools, event.callId)
        if (idx >= 0) run.tools[idx].status = '执行中'
        break
      }
      case 'tool_completed': {
        const idx = findToolIndex(run.tools, event.callId)
        if (idx >= 0) {
          run.tools[idx].status = mapToolStatus(event.status)
          run.tools[idx].elapsedMs = event.elapsedMs ?? null
          run.tools[idx].limitations = event.limitations || run.tools[idx].limitations
          run.tools[idx].modelStatus = event.modelStatus || null
          run.tools[idx].retried = Boolean(event.retried)
        } else {
          const tool = emptyTool(event.callId)
          tool.toolName = event.toolName || ''
          tool.status = mapToolStatus(event.status)
          tool.elapsedMs = event.elapsedMs ?? null
          tool.limitations = event.limitations || []
          tool.modelStatus = event.modelStatus || null
          run.tools.push(tool)
        }
        break
      }
      case 'confirmation_required':
        run.confirmations.push({
          id: event.confirmationId,
          token: event.token,
          runId,
          callId: event.callId,
          toolName: event.toolName,
          risk: event.risk,
          impact: event.impact,
          argumentSummary: event.argumentSummary,
          expiresAt: event.expiresAt,
          idempotent: true
        })
        confirmations.value = run.confirmations
        break
      case 'answer_delta':
        run.answer += event.delta || ''
        break
      case 'citation_update':
        run.claims = event.claims || run.claims
        break
      case 'artifact_ready':
        // 白名单：仅渲染后端已登记的制品类型。
        if (!ARTIFACT_KIND_WHITELIST.has(event.kind)) break
        run.artifacts.push({
          id: event.artifactId,
          kind: event.kind,
          mimeType: event.mimeType,
          size: event.size,
          expiresAt: event.expiresAt
        })
        artifacts.value = run.artifacts
        break
      case 'ui_intent':
        // 白名单：仅保留已登记的 UI intent 供工作台消费。
        if (UI_INTENT_WHITELIST.has(event.intent)) {
          run.uiIntents = run.uiIntents || []
          run.uiIntents.push(event.intent)
        }
        break
      case 'run_completed':
        run.status = event.status || 'completed'
        run.answer = event.answer || run.answer
        run.claims = event.claims || run.claims
        run.trustAssessment = event.trustAssessment || run.trustAssessment
        run.limitations = event.limitations || run.limitations
        appendAssistantMessage(runId, run)
        closeSubscription()
        break
      case 'run_failed':
        run.status = 'failed'
        run.limitations = event.error ? [event.error] : run.limitations
        closeSubscription()
        break
      case 'run_cancelled':
        run.status = 'cancelled'
        closeSubscription()
        break
      default:
        break
    }
  }

  function appendAssistantMessage(runId, run) {
    const sessionId = activeSessionId.value
    if (!sessionId) return
    const messages = ensureMessages(sessionId)
    // Avoid duplicate if already persisted (recovery scenario)
    if (messages.some((m) => m.role === 'assistant' && m.runId === runId)) return
    messages.push({
      id: `assistant-${runId}`,
      sessionId,
      role: 'assistant',
      runId,
      content: {
        answer: run.answer,
        claims: run.claims,
        trustAssessment: run.trustAssessment,
        limitations: run.limitations
      }
    })
  }

  async function cancelRun() {
    const runId = activeRunId.value
    if (!runId) return
    try {
      await cancelAgentRun(runId)
    } catch (err) {
      error.value = err?.message || '取消运行失败'
    }
    closeSubscription()
  }

  async function respondToConfirmation(confirmation, accepted) {
    const callId = confirmation?.callId
    const idx = confirmations.value.findIndex((c) => c.callId === callId)
    if (idx < 0) return
    try {
      await confirmAgentTool({
        runId: confirmation.runId,
        confirmationId: confirmation.id,
        token: confirmation.token,
        decision: accepted ? 'accept' : 'reject'
      })
      const current = confirmations.value.findIndex((item) => item.callId === callId)
      if (current >= 0) confirmations.value.splice(current, 1)
    } catch (err) {
      error.value = err?.message || '确认操作提交失败'
    }
  }

  function closeSubscription() {
    if (activeSubscription) {
      activeSubscription.close()
      activeSubscription = null
    }
    activeRunId.value = null
  }

  function reset() {
    closeSubscription()
    sessions.value = []
    activeSessionId.value = null
    messagesBySession.value = {}
    runsById.value = {}
    activeRunId.value = null
    eventCursorByRun.value = {}
    confirmations.value = []
    artifacts.value = []
    loading.value = false
    error.value = null
  }

  return {
    sessions,
    activeSessionId,
    messagesBySession,
    runsById,
    activeRunId,
    eventCursorByRun,
    confirmations,
    artifacts,
    loading,
    error,
    loadSessions,
    openSession,
    newSession,
    renameSession,
    removeSession,
    sendMessage,
    subscribeRun,
    applyEvent,
    cancelRun,
    respondToConfirmation,
    closeSubscription,
    reset
  }
})

function mapToolStatus(status) {
  const map = {
    success: '成功',
    partial: '部分完成',
    unavailable: '不可用',
    rejected: '已拒绝',
    failed: '失败',
    cancelled: '已取消'
  }
  return map[status] || (status ? String(status) : '未知')
}
