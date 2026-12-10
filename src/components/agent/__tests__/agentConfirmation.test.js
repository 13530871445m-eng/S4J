// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'

const mockSubscriptions = new Map()
let lastSubscription = null

vi.mock('@/services/agentApi.js', () => ({
  listAgentSessions: vi.fn(() => Promise.resolve([])),
  createAgentSession: vi.fn(() => Promise.resolve({ id: 's1', title: '新会话', status: 'active' })),
  updateAgentSession: vi.fn(() => Promise.resolve({ id: 's1', title: '新标题', status: 'active' })),
  deleteAgentSession: vi.fn(() => Promise.resolve(null)),
  listAgentMessages: vi.fn(() => Promise.resolve([])),
  sendAgentMessage: vi.fn(() => Promise.resolve({ runId: 'r1', messageId: 'm1', eventsUrl: '/api/agent/runs/r1/events' })),
  cancelAgentRun: vi.fn(() => Promise.resolve({ runId: 'r1', cancelled: true })),
  confirmAgentTool: vi.fn(() => Promise.resolve({ callId: 'c1', accepted: true })),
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

import AgentConfirmationDialog from '../AgentConfirmationDialog.vue'
import { useAgentChat } from '@/stores/agentChat'
import * as agentApi from '@/services/agentApi.js'

function mountDialog(props = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  return mount(AgentConfirmationDialog, {
    props: {
      confirmation: {
        callId: 'c1',
        toolName: 'GNN 训练',
        risk: 'high',
        impact: '将消耗 30 分钟 GPU 资源',
        argumentSummary: '事故图 ID: 28, 模型: gnn-v2',
        expiresAt: '2099-12-31T23:59:59Z',
        idempotent: true,
        ...props.confirmation
      }
    },
    global: { plugins: [pinia] }
  })
}

function resetApiMocks() {
  for (const fn of Object.values(agentApi)) {
    if (typeof fn?.mockClear === 'function') fn.mockClear()
  }
  mockSubscriptions.clear()
  lastSubscription = null
}

describe('agent confirmation dialog', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetApiMocks()
  })

  it('shows tool name, risk, impact, and argument summary', () => {
    const wrapper = mountDialog()
    expect(wrapper.text()).toContain('GNN 训练')
    expect(wrapper.text()).toContain('high')
    expect(wrapper.text()).toContain('将消耗 30 分钟 GPU 资源')
    expect(wrapper.text()).toContain('事故图 ID: 28, 模型: gnn-v2')
  })

  it('uses named action button, not generic 确定', () => {
    const wrapper = mountDialog()
    const acceptBtn = wrapper.find('[data-testid="confirm-accept"]')
    expect(acceptBtn.exists()).toBe(true)
    expect(acceptBtn.text()).toContain('确认执行 GNN 训练')
  })

  it('shows idempotency note when idempotent is true', () => {
    const wrapper = mountDialog({ confirmation: { idempotent: true } })
    expect(wrapper.text()).toContain('该操作不会因网络重试重复执行')
  })

  it('does not show idempotency note when idempotent is false', () => {
    const wrapper = mountDialog({ confirmation: { idempotent: false } })
    expect(wrapper.text()).not.toContain('该操作不会因网络重试重复执行')
  })

  it('accept is single-shot and disables after click', async () => {
    const wrapper = mountDialog()
    const acceptBtn = wrapper.find('[data-testid="confirm-accept"]')
    expect(acceptBtn.attributes('disabled')).toBeUndefined()
    await acceptBtn.trigger('click')
    expect(wrapper.emitted('accept')).toBeTruthy()
    expect(wrapper.emitted('accept')[0][0]).toMatchObject({ callId: 'c1', toolName: 'GNN 训练' })
    expect(acceptBtn.attributes('disabled')).toBeDefined()
  })

  it('reject is single-shot and disables after click', async () => {
    const wrapper = mountDialog()
    const rejectBtn = wrapper.find('[data-testid="confirm-reject"]')
    expect(rejectBtn.attributes('disabled')).toBeUndefined()
    await rejectBtn.trigger('click')
    expect(wrapper.emitted('reject')).toBeTruthy()
    expect(wrapper.emitted('reject')[0][0]).toMatchObject({ callId: 'c1' })
    expect(rejectBtn.attributes('disabled')).toBeDefined()
  })

  it('cannot accept expired confirmation', () => {
    const wrapper = mountDialog({
      confirmation: { expiresAt: '2020-01-01T00:00:00Z' }
    })
    const acceptBtn = wrapper.find('[data-testid="confirm-accept"]')
    expect(acceptBtn.attributes('disabled')).toBeDefined()
  })

  it('can still reject expired confirmation', async () => {
    const wrapper = mountDialog({
      confirmation: { expiresAt: '2020-01-01T00:00:00Z' }
    })
    const rejectBtn = wrapper.find('[data-testid="confirm-reject"]')
    expect(rejectBtn.attributes('disabled')).toBeUndefined()
    await rejectBtn.trigger('click')
    expect(wrapper.emitted('reject')).toBeTruthy()
  })
})

describe('agent recovery', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetApiMocks()
  })

  it('subscribes to latest run on session open to reconstruct state', async () => {
    agentApi.listAgentMessages.mockResolvedValueOnce([
      { id: 'm1', sessionId: 's1', role: 'user', content: { text: '分析事故' } },
      {
        id: 'm2',
        sessionId: 's1',
        role: 'assistant',
        runId: 'r-old',
        content: { answer: '事故原因：阀门泄漏' }
      }
    ])

    const store = useAgentChat()
    store.sessions = [{ id: 's1', title: '测试', status: 'active' }]
    await store.openSession('s1')

    // Should have subscribed to the run to replay events
    expect(agentApi.subscribeAgentRun).toHaveBeenCalledWith('r-old', expect.objectContaining({ afterSequence: 0 }))
    expect(lastSubscription).not.toBeNull()
    expect(lastSubscription.runId).toBe('r-old')
  })

  it('does not create duplicate assistant message when terminal event is replayed', async () => {
    agentApi.listAgentMessages.mockResolvedValueOnce([
      { id: 'm1', sessionId: 's1', role: 'user', content: { text: '分析事故' } },
      {
        id: 'm2',
        sessionId: 's1',
        role: 'assistant',
        runId: 'r-old',
        content: { answer: '事故原因：阀门泄漏' }
      }
    ])

    const store = useAgentChat()
    store.sessions = [{ id: 's1', title: '测试', status: 'active' }]
    await store.openSession('s1')

    // Simulate replay of terminal event
    store.applyEvent('r-old', {
      type: 'run_completed',
      sequence: 5,
      status: 'completed',
      answer: '事故原因：阀门泄漏',
      claims: [],
      trustAssessment: null,
      limitations: []
    })

    // Should NOT have a duplicate assistant message
    const messages = store.messagesBySession.s1
    const assistantMessages = messages.filter((m) => m.role === 'assistant')
    expect(assistantMessages).toHaveLength(1)
    expect(assistantMessages[0].id).toBe('m2')
  })

  it('closes subscription after terminal event on recovery', async () => {
    agentApi.listAgentMessages.mockResolvedValueOnce([
      { id: 'm1', sessionId: 's1', role: 'user', content: { text: '分析事故' } },
      {
        id: 'm2',
        sessionId: 's1',
        role: 'assistant',
        runId: 'r-old',
        content: { answer: '事故原因' }
      }
    ])

    const store = useAgentChat()
    store.sessions = [{ id: 's1', title: '测试', status: 'active' }]
    await store.openSession('s1')

    expect(lastSubscription.closed).toBe(false)

    store.applyEvent('r-old', { type: 'run_completed', sequence: 3, status: 'completed', answer: '事故原因' })

    expect(lastSubscription.closed).toBe(true)
  })

  it('does not subscribe when session has no assistant messages', async () => {
    agentApi.listAgentMessages.mockResolvedValueOnce([
      { id: 'm1', sessionId: 's1', role: 'user', content: { text: '分析事故' } }
    ])

    const store = useAgentChat()
    store.sessions = [{ id: 's1', title: '测试', status: 'active' }]
    await store.openSession('s1')

    expect(agentApi.subscribeAgentRun).not.toHaveBeenCalled()
  })
})
