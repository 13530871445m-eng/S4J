// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  listAgentSessions,
  createAgentSession,
  updateAgentSession,
  deleteAgentSession,
  listAgentMessages,
  sendAgentMessage,
  cancelAgentRun,
  subscribeAgentRun
} from '../agentApi.js'

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

describe('agent api — REST helpers', () => {
  beforeEach(() => {
    global.fetch = vi.fn()
  })

  it('lists sessions', async () => {
    fetch.mockResolvedValueOnce(jsonResponse([{ id: 's1', title: '事故复盘' }]))
    const sessions = await listAgentSessions()
    expect(sessions).toEqual([{ id: 's1', title: '事故复盘' }])
    expect(fetch).toHaveBeenCalledWith(
      '/api/agent/sessions',
      expect.objectContaining({ method: 'GET', credentials: 'include' })
    )
  })

  it('creates a session and returns the inner session object', async () => {
    fetch.mockResolvedValueOnce(jsonResponse({ id: 's1', title: '事故复盘', status: 'active' }))
    const session = await createAgentSession({ title: '事故复盘' })
    expect(session).toEqual({ id: 's1', title: '事故复盘', status: 'active' })
    expect(fetch).toHaveBeenCalledWith(
      '/api/agent/sessions',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        body: JSON.stringify({ title: '事故复盘' })
      })
    )
  })

  it('updates a session', async () => {
    fetch.mockResolvedValueOnce(jsonResponse({ id: 's1', title: '新标题', status: 'active' }))
    const session = await updateAgentSession('s1', { title: '新标题' })
    expect(session.id).toBe('s1')
    expect(fetch).toHaveBeenCalledWith(
      '/api/agent/sessions/s1',
      expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ title: '新标题' }) })
    )
  })

  it('deletes a session', async () => {
    fetch.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await deleteAgentSession('s1')
    expect(fetch).toHaveBeenCalledWith(
      '/api/agent/sessions/s1',
      expect.objectContaining({ method: 'DELETE' })
    )
  })

  it('lists messages for a session', async () => {
    fetch.mockResolvedValueOnce(jsonResponse([{ id: 'm1', role: 'user', content: { text: 'hi' } }]))
    const messages = await listAgentMessages('s1')
    expect(messages).toHaveLength(1)
    expect(messages[0].id).toBe('m1')
  })

  it('sends a message and returns runId + eventsUrl', async () => {
    fetch.mockResolvedValueOnce(jsonResponse({
      runId: 'r1',
      messageId: 'm2',
      eventsUrl: '/api/agent/runs/r1/events'
    }, 202))
    const result = await sendAgentMessage('s1', { text: '分析事故 28', accidentId: 28 })
    expect(result.runId).toBe('r1')
    expect(result.eventsUrl).toBe('/api/agent/runs/r1/events')
    expect(fetch).toHaveBeenCalledWith(
      '/api/agent/sessions/s1/messages',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ text: '分析事故 28', accidentId: 28 })
      })
    )
  })

  it('cancels a run', async () => {
    fetch.mockResolvedValueOnce(jsonResponse({ runId: 'r1', cancelled: true }, 202))
    const result = await cancelAgentRun('r1')
    expect(result.cancelled).toBe(true)
    expect(fetch).toHaveBeenCalledWith(
      '/api/agent/runs/r1/cancel',
      expect.objectContaining({ method: 'POST' })
    )
  })
})

describe('agent api — SSE subscription', () => {
  function createMockEventSource() {
    const listeners = {}
    const source = {
      addEventListener(name, handler) {
        if (!listeners[name]) listeners[name] = []
        listeners[name].push(handler)
      },
      removeEventListener(name, handler) {
        if (!listeners[name]) return
        listeners[name] = listeners[name].filter((h) => h !== handler)
      },
      close: vi.fn(),
      _emit(name, data) {
        const event = { data: typeof data === 'string' ? data : JSON.stringify(data) }
        for (const handler of listeners[name] || []) handler(event)
      },
      _url: null
    }
    return source
  }

  it('opens the correct URL with afterSequence and reports events', () => {
    const mockSource = createMockEventSource()
    const factory = vi.fn((url) => { mockSource._url = url; return mockSource })
    const events = []
    const sub = subscribeAgentRun('r1', { afterSequence: 4, onEvent: (e) => events.push(e), eventSourceFactory: factory })

    expect(factory).toHaveBeenCalledWith('/api/agent/runs/r1/events?afterSequence=4')

    mockSource._emit('tool_started', { sequence: 5, callId: 'c1', toolName: 'accident_get' })
    mockSource._emit('tool_completed', { sequence: 6, callId: 'c1', toolName: 'accident_get', status: 'success' })

    expect(events).toHaveLength(2)
    expect(events[0]).toMatchObject({ type: 'tool_started', sequence: 5, callId: 'c1' })
    expect(events[1]).toMatchObject({ type: 'tool_completed', sequence: 6 })

    sub.close()
    expect(mockSource.close).toHaveBeenCalled()
  })

  it('ignores duplicate or out-of-order sequences', () => {
    const mockSource = createMockEventSource()
    const factory = () => mockSource
    const events = []
    subscribeAgentRun('r1', { afterSequence: 3, onEvent: (e) => events.push(e), eventSourceFactory: factory })

    mockSource._emit('run_started', { sequence: 3 }) // duplicate — ignored
    mockSource._emit('plan_summary', { sequence: 2 }) // out-of-order — ignored
    mockSource._emit('tool_started', { sequence: 4, callId: 'c1' }) // ok

    expect(events).toHaveLength(1)
    expect(events[0].sequence).toBe(4)
  })

  it('reports errors via onError', () => {
    const mockSource = createMockEventSource()
    const factory = () => mockSource
    const errors = []
    subscribeAgentRun('r1', { onError: (e) => errors.push(e), eventSourceFactory: factory })

    mockSource.onerror = null
    mockSource.onerror = (error) => errors.push(error)
    // Simulate error
    if (mockSource.onerror) mockSource.onerror(new Event('error'))

    expect(errors).toHaveLength(1)
  })

  it('tracks lastSequence via getLastSequence', () => {
    const mockSource = createMockEventSource()
    const factory = () => mockSource
    const sub = subscribeAgentRun('r1', { afterSequence: 10, onEvent: () => {}, eventSourceFactory: factory })

    expect(sub.getLastSequence()).toBe(10)
    mockSource._emit('tool_completed', { sequence: 15 })
    expect(sub.getLastSequence()).toBe(15)
  })
})
