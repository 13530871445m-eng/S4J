// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'

vi.mock('@/services/agentApi.js', () => ({
  listAgentSessions: vi.fn(() => Promise.resolve([])),
  createAgentSession: vi.fn(() => Promise.resolve({ id: 's1', title: '新会话', status: 'active' })),
  updateAgentSession: vi.fn(() => Promise.resolve({ id: 's1', title: '新标题', status: 'active' })),
  deleteAgentSession: vi.fn(() => Promise.resolve(null)),
  listAgentMessages: vi.fn(() => Promise.resolve([])),
  sendAgentMessage: vi.fn(() => Promise.resolve({ runId: 'r1', messageId: 'm1', eventsUrl: '/api/agent/runs/r1/events' })),
  cancelAgentRun: vi.fn(() => Promise.resolve({ runId: 'r1', cancelled: true })),
  subscribeAgentRun: vi.fn(() => ({ close: vi.fn(), getLastSequence: () => 0 }))
}))

import AgentWorkspace from '../AgentWorkspace.vue'
import AgentSessionList from '../AgentSessionList.vue'
import AgentComposer from '../AgentComposer.vue'
import * as agentApi from '@/services/agentApi.js'
import { useAgentChat } from '@/stores/agentChat'

function mountWorkspace() {
  const pinia = createPinia()
  setActivePinia(pinia)
  return mount(AgentWorkspace, { global: { plugins: [pinia] } })
}

describe('agent workspace', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    for (const fn of Object.values(agentApi)) {
      if (typeof fn?.mockClear === 'function') fn.mockClear()
    }
  })

  it('loads sessions on mount and shows empty state', async () => {
    agentApi.listAgentSessions.mockResolvedValueOnce([])
    const wrapper = mountWorkspace()
    await vi.dynamicImportSettled()
    expect(agentApi.listAgentSessions).toHaveBeenCalled()
    expect(wrapper.text()).toContain('尚无会话')
  })

  it('creates a new session when clicking the create button', async () => {
    agentApi.listAgentSessions.mockResolvedValueOnce([])
    agentApi.createAgentSession.mockResolvedValueOnce({ id: 's1', title: '新会话', status: 'active' })
    const wrapper = mountWorkspace()
    await vi.dynamicImportSettled()

    await wrapper.find('[data-testid="new-session-btn"]').trigger('click')
    await vi.dynamicImportSettled()

    expect(agentApi.createAgentSession).toHaveBeenCalledWith({ title: '新会话' })
    expect(wrapper.text()).toContain('新会话')
  })

  it('selects a session from the list', async () => {
    agentApi.listAgentSessions.mockResolvedValueOnce([
      { id: 's1', title: '事故复盘', status: 'active' }
    ])
    agentApi.listAgentMessages.mockResolvedValueOnce([
      { id: 'm1', sessionId: 's1', role: 'user', content: { text: '你好' } }
    ])
    const wrapper = mountWorkspace()
    await vi.dynamicImportSettled()

    const sessionBtn = wrapper.find('[data-testid="session-item-s1"]')
    expect(sessionBtn.exists()).toBe(true)
    await sessionBtn.trigger('click')
    await vi.dynamicImportSettled()

    expect(agentApi.listAgentMessages).toHaveBeenCalledWith('s1')
    expect(wrapper.text()).toContain('你好')
  })

  it('creates a session from an empty-state prompt so the composer can send', async () => {
    agentApi.listAgentSessions.mockResolvedValueOnce([])
    agentApi.createAgentSession.mockResolvedValueOnce({ id: 's-prompt', title: '按设备归纳高风险事故致因', status: 'active' })
    const wrapper = mountWorkspace()
    await vi.dynamicImportSettled()

    const card = wrapper.findAll('.prompt-card').find((node) => node.text().includes('设备致因'))
    expect(card).toBeTruthy()
    await card.trigger('click')
    await vi.dynamicImportSettled()

    expect(agentApi.createAgentSession).toHaveBeenCalledWith({ title: '按设备归纳高风险事故致因' })
    const textarea = wrapper.get('[data-testid="composer-input"]')
    expect(textarea.element.disabled).toBe(false)
    expect(textarea.element.value).toBe('按设备归纳高风险事故致因')
  })

  it('creates a session when the composer submits without an active session', async () => {
    agentApi.listAgentSessions.mockResolvedValueOnce([])
    agentApi.createAgentSession.mockResolvedValueOnce({ id: 's-new', title: '分析事故 28', status: 'active' })
    agentApi.sendAgentMessage.mockResolvedValueOnce({ runId: 'r1', messageId: 'm1', eventsUrl: '/api/agent/runs/r1/events' })
    const wrapper = mountWorkspace()
    await vi.dynamicImportSettled()

    const textarea = wrapper.get('[data-testid="composer-input"]')
    expect(textarea.element.disabled).toBe(false)
    await textarea.setValue('分析事故 28')
    await textarea.trigger('keydown', { key: 'Enter' })
    await vi.dynamicImportSettled()

    expect(agentApi.createAgentSession).toHaveBeenCalledWith({ title: '分析事故 28' })
    expect(agentApi.sendAgentMessage).toHaveBeenCalledWith('s-new', expect.objectContaining({ text: '分析事故 28' }))
  })

  it('submits non-empty text via the composer', async () => {
    agentApi.listAgentSessions.mockResolvedValueOnce([])
    agentApi.createAgentSession.mockResolvedValueOnce({ id: 's1', title: '新会话', status: 'active' })
    agentApi.sendAgentMessage.mockResolvedValueOnce({ runId: 'r1', messageId: 'm1', eventsUrl: '/api/agent/runs/r1/events' })
    const wrapper = mountWorkspace()
    await vi.dynamicImportSettled()

    // Create a session first
    await wrapper.find('[data-testid="new-session-btn"]').trigger('click')
    await vi.dynamicImportSettled()

    // Type and submit
    const textarea = wrapper.find('[data-testid="composer-input"]')
    await textarea.setValue('分析事故 28')
    await textarea.trigger('keydown', { key: 'Enter' })
    await vi.dynamicImportSettled()

    expect(agentApi.sendAgentMessage).toHaveBeenCalledWith('s1', expect.objectContaining({ text: '分析事故 28' }))
  })

  it('ignores whitespace-only input', async () => {
    agentApi.listAgentSessions.mockResolvedValueOnce([])
    agentApi.createAgentSession.mockResolvedValueOnce({ id: 's1', title: '新会话', status: 'active' })
    const wrapper = mountWorkspace()
    await vi.dynamicImportSettled()

    await wrapper.find('[data-testid="new-session-btn"]').trigger('click')
    await vi.dynamicImportSettled()

    const textarea = wrapper.find('[data-testid="composer-input"]')
    await textarea.setValue('   ')
    await textarea.trigger('keydown', { key: 'Enter' })
    await vi.dynamicImportSettled()

    expect(agentApi.sendAgentMessage).not.toHaveBeenCalled()
  })

  it('shows cancel button and cancels a running run', async () => {
    agentApi.listAgentSessions.mockResolvedValueOnce([])
    agentApi.createAgentSession.mockResolvedValueOnce({ id: 's1', title: '新会话', status: 'active' })
    agentApi.sendAgentMessage.mockResolvedValueOnce({ runId: 'r1', messageId: 'm1', eventsUrl: '/api/agent/runs/r1/events' })
    agentApi.cancelAgentRun.mockResolvedValueOnce({ runId: 'r1', cancelled: true })
    const wrapper = mountWorkspace()
    await vi.dynamicImportSettled()

    await wrapper.find('[data-testid="new-session-btn"]').trigger('click')
    await vi.dynamicImportSettled()

    const textarea = wrapper.find('[data-testid="composer-input"]')
    await textarea.setValue('测试取消')
    await textarea.trigger('keydown', { key: 'Enter' })
    await vi.dynamicImportSettled()

    // Cancel button should be visible
    const cancelBtn = wrapper.find('[data-testid="cancel-run-btn"]')
    expect(cancelBtn.exists()).toBe(true)

    await cancelBtn.trigger('click')
    await vi.dynamicImportSettled()

    expect(agentApi.cancelAgentRun).toHaveBeenCalledWith('r1')
  })
})

describe('agent session list', () => {
  it('renders sessions and emits select', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(AgentSessionList, {
      props: {
        sessions: [
          { id: 's1', title: '会话1', status: 'active' },
          { id: 's2', title: '会话2', status: 'active' }
        ],
        activeId: 's1'
      },
      global: { plugins: [pinia] }
    })
    expect(wrapper.text()).toContain('会话1')
    expect(wrapper.text()).toContain('会话2')
    await wrapper.find('[data-testid="session-item-s2"]').trigger('click')
    expect(wrapper.emitted('select')).toBeTruthy()
    expect(wrapper.emitted('select')[0]).toEqual(['s2'])
  })

  it('emits create on new session button click', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(AgentSessionList, {
      props: { sessions: [], activeId: null },
      global: { plugins: [pinia] }
    })
    await wrapper.find('[data-testid="new-session-btn"]').trigger('click')
    expect(wrapper.emitted('create')).toBeTruthy()
  })
})

describe('agent composer', () => {
  it('emits submit on Enter without Shift', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(AgentComposer, {
      props: { disabled: false, running: false },
      global: { plugins: [pinia] }
    })
    const textarea = wrapper.find('[data-testid="composer-input"]')
    await textarea.setValue('测试提交')
    await textarea.trigger('keydown', { key: 'Enter' })
    expect(wrapper.emitted('submit')).toBeTruthy()
    expect(wrapper.emitted('submit')[0]).toEqual(['测试提交'])
  })

  it('does not submit on Shift+Enter', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(AgentComposer, {
      props: { disabled: false, running: false },
      global: { plugins: [pinia] }
    })
    const textarea = wrapper.find('[data-testid="composer-input"]')
    await textarea.setValue('换行不提交')
    await textarea.trigger('keydown', { key: 'Enter', shiftKey: true })
    expect(wrapper.emitted('submit')).toBeFalsy()
  })

  it('shows cancel button only when running', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(AgentComposer, {
      props: { disabled: false, running: false },
      global: { plugins: [pinia] }
    })
    expect(wrapper.find('[data-testid="cancel-run-btn"]').exists()).toBe(false)

    await wrapper.setProps({ running: true })
    expect(wrapper.find('[data-testid="cancel-run-btn"]').exists()).toBe(true)
  })

  it('emits cancel on cancel button click', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(AgentComposer, {
      props: { disabled: false, running: true },
      global: { plugins: [pinia] }
    })
    await wrapper.find('[data-testid="cancel-run-btn"]').trigger('click')
    expect(wrapper.emitted('cancel')).toBeTruthy()
  })
})
