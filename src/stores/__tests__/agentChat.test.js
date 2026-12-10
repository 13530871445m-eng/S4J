// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

const mockSubscriptions = new Map()
let lastSubscription = null

vi.mock('../../services/agentApi.js', () => ({
  listAgentSessions: vi.fn(),
  createAgentSession: vi.fn(),
  updateAgentSession: vi.fn(),
  deleteAgentSession: vi.fn(),
  listAgentMessages: vi.fn(),
  sendAgentMessage: vi.fn(),
  cancelAgentRun: vi.fn(),
  confirmAgentTool: vi.fn(),
  subscribeAgentRun: vi.fn((runId, { afterSequence = 0, onEvent } = {}) => {
    const sub = {
      runId,
      afterSequence,
      onEvent,
      closed: false,
      lastSequence: afterSequence,
      close() { this.closed = true },
      getLastSequence() { return this.lastSequence },
      emit(event) { if (!this.closed && this.onEvent) this.onEvent(event) }
    }
    mockSubscriptions.set(runId, sub)
    lastSubscription = sub
    return sub
  })
}))

import { useAgentChat } from '../agentChat.js'
import * as agentApi from '../../services/agentApi.js'

function resetApiMocks() {
  for (const fn of Object.values(agentApi)) {
    if (typeof fn?.mockClear === 'function') fn.mockClear()
  }
  mockSubscriptions.clear()
  lastSubscription = null
}

describe('agentChat store', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetApiMocks()
  })

  it('loads sessions', async () => {
    agentApi.listAgentSessions.mockResolvedValueOnce([
      { id: 's1', title: '事故复盘', status: 'active' },
      { id: 's2', title: '屏障评估', status: 'active' }
    ])
    const store = useAgentChat()
    await store.loadSessions()
    expect(store.sessions).toHaveLength(2)
    expect(store.sessions[0].id).toBe('s1')
    expect(store.loading).toBe(false)
  })

  it('creates a new session and opens it', async () => {
    agentApi.createAgentSession.mockResolvedValueOnce({ id: 's3', title: '新会话', status: 'active' })
    const store = useAgentChat()
    await store.newSession({ title: '新会话' })
    expect(store.activeSessionId).toBe('s3')
    expect(store.sessions.some((s) => s.id === 's3')).toBe(true)
  })

  it('opens a session and loads its messages', async () => {
    agentApi.listAgentMessages.mockResolvedValueOnce([
      { id: 'm1', sessionId: 's1', role: 'user', content: { text: '你好' } }
    ])
    const store = useAgentChat()
    store.sessions = [{ id: 's1', title: '测试', status: 'active' }]
    await store.openSession('s1')
    expect(store.activeSessionId).toBe('s1')
    expect(store.messagesBySession.s1).toHaveLength(1)
    expect(store.messagesBySession.s1[0].id).toBe('m1')
  })

  it('sends a message and subscribes to the run', async () => {
    agentApi.sendAgentMessage.mockResolvedValueOnce({
      runId: 'r1', messageId: 'm2', eventsUrl: '/api/agent/runs/r1/events'
    })
    const store = useAgentChat()
    store.sessions = [{ id: 's1', title: '测试', status: 'active' }]
    store.activeSessionId = 's1'
    store.messagesBySession = { s1: [] }

    await store.sendMessage({ text: '分析事故 28', accidentId: 28 })

    expect(agentApi.sendAgentMessage).toHaveBeenCalledWith('s1', { text: '分析事故 28', accidentId: 28 })
    expect(store.messagesBySession.s1.some((m) => m.role === 'user')).toBe(true)
    expect(store.activeRunId).toBe('r1')
    expect(store.runsById.r1).toBeDefined()
    expect(store.runsById.r1.status).toBe('received')
    expect(lastSubscription).not.toBeNull()
    expect(lastSubscription.runId).toBe('r1')
  })

  it('applies events in order and ignores duplicates', async () => {
    agentApi.sendAgentMessage.mockResolvedValueOnce({
      runId: 'r1', messageId: 'm1', eventsUrl: '/api/agent/runs/r1/events'
    })
    const store = useAgentChat()
    store.sessions = [{ id: 's1', title: '测试', status: 'active' }]
    store.activeSessionId = 's1'
    store.messagesBySession = { s1: [] }
    await store.sendMessage({ text: '测试' })

    // Apply events
    store.applyEvent('r1', { type: 'run_started', sequence: 1 })
    store.applyEvent('r1', { type: 'plan_summary', sequence: 2, planSummary: '加载事故 → 分析 → 检索相似案例' })
    store.applyEvent('r1', { type: 'tool_started', sequence: 3, callId: 'c1', toolName: 'accident_get' })

    // Duplicate sequence — ignored
    store.applyEvent('r1', { type: 'tool_started', sequence: 3, callId: 'c1', toolName: 'accident_get' })
    // Out-of-order — ignored
    store.applyEvent('r1', { type: 'plan_summary', sequence: 2, planSummary: '旧内容' })

    const run = store.runsById.r1
    expect(run.lastSequence).toBe(3)
    expect(run.planSummary).toBe('加载事故 → 分析 → 检索相似案例')
    expect(run.tools).toHaveLength(1)
    expect(run.tools[0]).toMatchObject({ callId: 'c1', toolName: 'accident_get', status: '执行中' })
  })

  it('streams answer_delta and completes the run', async () => {
    agentApi.sendAgentMessage.mockResolvedValueOnce({
      runId: 'r1', messageId: 'm1', eventsUrl: '/api/agent/runs/r1/events'
    })
    const store = useAgentChat()
    store.sessions = [{ id: 's1', title: '测试', status: 'active' }]
    store.activeSessionId = 's1'
    store.messagesBySession = { s1: [] }
    await store.sendMessage({ text: '测试' })

    store.applyEvent('r1', { type: 'run_started', sequence: 1 })
    store.applyEvent('r1', { type: 'answer_delta', sequence: 2, delta: '事故原因' })
    store.applyEvent('r1', { type: 'answer_delta', sequence: 3, delta: '：阀门泄漏' })

    expect(store.runsById.r1.answer).toBe('事故原因：阀门泄漏')

    store.applyEvent('r1', {
      type: 'run_completed',
      sequence: 4,
      status: 'completed',
      answer: '事故原因：阀门泄漏',
      claims: [{ id: 'c1', text: '阀门泄漏', kind: 'fact', evidenceRefs: ['case:28:直接原因'] }],
      trustAssessment: { level: 'medium', evidenceCoverage: 0.8 },
      limitations: ['数据不完整']
    })

    expect(store.runsById.r1.status).toBe('completed')
    // Assistant message appended
    const messages = store.messagesBySession.s1
    const assistantMsg = messages.find((m) => m.role === 'assistant')
    expect(assistantMsg).toBeDefined()
    expect(assistantMsg.content.answer).toBe('事故原因：阀门泄漏')
    // Subscription closed
    expect(lastSubscription.closed).toBe(true)
  })

  it('handles run_failed by retaining timeline and closing subscription', async () => {
    agentApi.sendAgentMessage.mockResolvedValueOnce({
      runId: 'r1', messageId: 'm1', eventsUrl: '/api/agent/runs/r1/events'
    })
    const store = useAgentChat()
    store.sessions = [{ id: 's1', title: '测试', status: 'active' }]
    store.activeSessionId = 's1'
    store.messagesBySession = { s1: [] }
    await store.sendMessage({ text: '测试' })

    store.applyEvent('r1', { type: 'run_started', sequence: 1 })
    store.applyEvent('r1', { type: 'tool_started', sequence: 2, callId: 'c1', toolName: 'accident_get' })
    store.applyEvent('r1', { type: 'run_failed', sequence: 3, error: '工具不可用' })

    expect(store.runsById.r1.status).toBe('failed')
    expect(store.runsById.r1.tools).toHaveLength(1) // timeline retained
    expect(lastSubscription.closed).toBe(true)
  })

  it('cancels a run', async () => {
    agentApi.sendAgentMessage.mockResolvedValueOnce({
      runId: 'r1', messageId: 'm1', eventsUrl: '/api/agent/runs/r1/events'
    })
    agentApi.cancelAgentRun.mockResolvedValueOnce({ runId: 'r1', cancelled: true })
    const store = useAgentChat()
    store.sessions = [{ id: 's1', title: '测试', status: 'active' }]
    store.activeSessionId = 's1'
    store.messagesBySession = { s1: [] }
    await store.sendMessage({ text: '测试' })

    await store.cancelRun()
    expect(agentApi.cancelAgentRun).toHaveBeenCalledWith('r1')
    expect(lastSubscription.closed).toBe(true)
  })

  it('closes subscription on session change', async () => {
    agentApi.sendAgentMessage.mockResolvedValueOnce({
      runId: 'r1', messageId: 'm1', eventsUrl: '/api/agent/runs/r1/events'
    })
    agentApi.listAgentMessages.mockResolvedValueOnce([])
    const store = useAgentChat()
    store.sessions = [
      { id: 's1', title: '会话1', status: 'active' },
      { id: 's2', title: '会话2', status: 'active' }
    ]
    store.activeSessionId = 's1'
    store.messagesBySession = { s1: [], s2: [] }
    await store.sendMessage({ text: '测试' })

    expect(lastSubscription.closed).toBe(false)
    // Switch to another session
    await store.openSession('s2')
    expect(lastSubscription.closed).toBe(true)
    expect(store.activeRunId).toBe(null)
  })

  it('renames a session', async () => {
    agentApi.updateAgentSession.mockResolvedValueOnce({ id: 's1', title: '新名称', status: 'active' })
    const store = useAgentChat()
    store.sessions = [{ id: 's1', title: '旧名称', status: 'active' }]
    await store.renameSession('s1', '新名称')
    expect(store.sessions[0].title).toBe('新名称')
  })

  it('removes a session', async () => {
    agentApi.deleteAgentSession.mockResolvedValueOnce(null)
    const store = useAgentChat()
    store.sessions = [
      { id: 's1', title: '会话1', status: 'active' },
      { id: 's2', title: '会话2', status: 'active' }
    ]
    store.activeSessionId = 's1'
    await store.removeSession('s1')
    expect(store.sessions.some((s) => s.id === 's1')).toBe(false)
    expect(store.activeSessionId).toBe(null)
  })

  it('captures confirmation id/token and submits via the runs confirmations endpoint', async () => {
    agentApi.sendAgentMessage.mockResolvedValueOnce({
      runId: 'r1', messageId: 'm1', eventsUrl: '/api/agent/runs/r1/events'
    })
    agentApi.confirmAgentTool.mockResolvedValueOnce({ decision: 'accepted' })
    const store = useAgentChat()
    store.sessions = [{ id: 's1', title: '测试', status: 'active' }]
    store.activeSessionId = 's1'
    store.messagesBySession = { s1: [] }
    await store.sendMessage({ text: '测试' })

    store.applyEvent('r1', {
      type: 'confirmation_required',
      sequence: 1,
      callId: 'c1',
      toolName: 'report_generate',
      confirmationId: 'conf-1',
      token: 'tok-abc',
      risk: 'write',
      impact: '生成报告',
      argumentSummary: 'accidentId=28',
      expiresAt: '2099-12-31T23:59:59Z'
    })

    expect(store.confirmations).toHaveLength(1)
    expect(store.confirmations[0]).toMatchObject({ id: 'conf-1', token: 'tok-abc', runId: 'r1', idempotent: true })

    await store.respondToConfirmation(store.confirmations[0], true)
    expect(agentApi.confirmAgentTool).toHaveBeenCalledWith({
      runId: 'r1',
      confirmationId: 'conf-1',
      token: 'tok-abc',
      decision: 'accept'
    })
    expect(store.confirmations).toHaveLength(0)
  })

  it('drops the optimistic message when sending fails', async () => {
    agentApi.sendAgentMessage.mockRejectedValueOnce(new Error('发送消息失败'))
    const store = useAgentChat()
    store.activeSessionId = 's1'
    store.messagesBySession = { s1: [] }
    await store.sendMessage({ text: '你好' })
    expect(store.messagesBySession.s1).toHaveLength(0)
    expect(store.error).toContain('发送消息失败')
  })

  it('keeps a confirmation card when the server rejects the decision', async () => {
    agentApi.sendAgentMessage.mockResolvedValueOnce({ runId: 'r1', messageId: 'm1' })
    agentApi.confirmAgentTool.mockRejectedValueOnce(new Error('确认操作提交失败'))
    const store = useAgentChat()
    store.activeSessionId = 's1'
    store.messagesBySession = { s1: [] }
    await store.sendMessage({ text: '测试' })
    store.applyEvent('r1', {
      type: 'confirmation_required',
      sequence: 1,
      callId: 'c1',
      confirmationId: 'conf-1',
      token: 'tok-abc',
      toolName: 'report_generate'
    })
    await store.respondToConfirmation(store.confirmations[0], false)
    expect(store.confirmations).toHaveLength(1)
    expect(store.error).toContain('确认操作提交失败')
  })

  it('does not attach an older session run after switching', async () => {
    let releaseFirst
    agentApi.listAgentMessages.mockImplementationOnce(() => new Promise((resolve) => { releaseFirst = resolve }))
    agentApi.listAgentMessages.mockResolvedValueOnce([
      { id: 'm2', sessionId: 's2', role: 'assistant', runId: 'r2', runStatus: 'executing', content: {} }
    ])
    const store = useAgentChat()
    const first = store.openSession('s1')
    const second = store.openSession('s2')
    await second
    releaseFirst([
      { id: 'm1', sessionId: 's1', role: 'assistant', runId: 'r1', runStatus: 'executing', content: {} }
    ])
    await first
    expect(store.activeSessionId).toBe('s2')
    expect(store.activeRunId).toBe('r2')
    expect(lastSubscription.runId).toBe('r2')
  })

  it('does not replay a finished run when opening its session', async () => {
    agentApi.listAgentMessages.mockResolvedValueOnce([
      { id: 'm1', sessionId: 's1', role: 'assistant', runId: 'r1', runStatus: 'completed', content: { answer: '已完成' } }
    ])
    const store = useAgentChat()
    await store.openSession('s1')
    expect(agentApi.subscribeAgentRun).not.toHaveBeenCalled()
    expect(store.activeRunId).toBe(null)
  })

  it('shows an unknown tool status instead of success', async () => {
    agentApi.sendAgentMessage.mockResolvedValueOnce({ runId: 'r1', messageId: 'm1' })
    const store = useAgentChat()
    store.activeSessionId = 's1'
    store.messagesBySession = { s1: [] }
    await store.sendMessage({ text: '测试' })
    store.applyEvent('r1', { type: 'tool_completed', sequence: 1, callId: 'c1', status: 'weird', toolName: 'accident_get' })
    expect(store.runsById.r1.tools[0].status).toBe('weird')
  })

  it('only retains whitelisted artifact kinds and ui intents', async () => {
    agentApi.sendAgentMessage.mockResolvedValueOnce({
      runId: 'r1', messageId: 'm1', eventsUrl: '/api/agent/runs/r1/events'
    })
    const store = useAgentChat()
    store.sessions = [{ id: 's1', title: '测试', status: 'active' }]
    store.activeSessionId = 's1'
    store.messagesBySession = { s1: [] }
    await store.sendMessage({ text: '测试' })

    store.applyEvent('r1', { type: 'artifact_ready', sequence: 1, artifactId: 'a1', kind: 'report', mimeType: 'application/pdf', size: 100, expiresAt: null })
    store.applyEvent('r1', { type: 'artifact_ready', sequence: 2, artifactId: 'a2', kind: 'evil', mimeType: 'application/octet-stream', size: 1, expiresAt: null })
    store.applyEvent('r1', { type: 'ui_intent', sequence: 3, intent: 'artifact.report' })
    store.applyEvent('r1', { type: 'ui_intent', sequence: 4, intent: 'evil.action' })

    expect(store.runsById.r1.artifacts).toHaveLength(1)
    expect(store.runsById.r1.artifacts[0].id).toBe('a1')
    expect(store.runsById.r1.uiIntents).toEqual(['artifact.report'])
  })
})
