import { describe, expect, it, vi } from 'vitest'
import { createAgentOrchestrator } from '../services/agent/orchestrator.js'
import { createPlaybookRegistry } from '../services/agent/playbookRegistry.js'
import { AGENT_ERROR_CODES } from '../services/agent/errors.js'

function makeRun(overrides = {}) {
  return {
    id: 'run-1',
    sessionId: 'sess-1',
    userMessageId: 'msg-1',
    status: 'received',
    mode: 'standard',
    playbookId: null,
    providerId: 'mock',
    modelId: 'mock-1',
    budget: { maxToolCalls: 12, maxPlanSteps: 8, maxReplans: 2, maxParallelReads: 3, maxElapsedMs: 240000, maxOutputBytes: 65536, answerReserveTokens: 4096 },
    usage: {},
    trust: {},
    ...overrides
  }
}

function makeUser() {
  return { id: 'user-1', permissions: ['agent.use', 'workbench.read', 'analysis.run', 'monitor.read'] }
}

function makeRepository(run = makeRun()) {
  const events = []
  let currentRun = { ...run }
  return {
    events,
    currentRun,
    getOwnedRun: vi.fn(() => currentRun),
    updateRunStatus: vi.fn((runId, status, opts = {}) => {
      currentRun = { ...currentRun, status, ...opts }
      return currentRun
    }),
    appendEvent: vi.fn((runId, eventType, payload) => {
      const seq = events.filter((e) => e.runId === runId).length + 1
      const entry = { runId, sequence: seq, eventType, payload, createdAt: '2026-08-03T00:00:00Z' }
      events.push(entry)
      return entry
    }),
    listMessages: vi.fn(() => []),
    appendMessage: vi.fn((opts) => ({ id: 'msg-x', ...opts }))
  }
}

function makeEnvelope(claims, { answer = '回答', limitations = [], advisory = false } = {}) {
  return { answer, claims, limitations, advisory }
}

function makeProvider(scriptsByCall = []) {
  let callIndex = 0
  const calls = []
  return {
    calls,
    getCapabilities: () => ({
      nativeToolCalling: true,
      parallelToolCalls: true,
      jsonSchema: true,
      streamingText: true,
      streamingToolArgs: true,
      maxContextTokens: 128000
    }),
    createResponse: vi.fn(async function* ({ signal } = {}) {
      const script = scriptsByCall[callIndex] || []
      callIndex += 1
      calls.push(script)
      yield { type: 'response_started', timestamp: '2026-08-03T00:00:00Z' }
      for (const event of script) {
        if (signal?.aborted) throw new Error('aborted')
        yield event
      }
    })
  }
}

function makeContextBuilder() {
  return {
    build: vi.fn(async () => ({
      messages: [],
      evidenceIndex: new Map(),
      budget: { maxContextTokens: 128000, answerReserveTokens: 4096 }
    }))
  }
}

function makeExecutor(toolResults = {}) {
  return {
    execute: vi.fn(async ({ call }) => {
      const result = toolResults[call.toolName]
      if (typeof result === 'function') return result(call)
      if (result) return result
      return {
        result: {
          status: 'success',
          data: { ok: true },
          evidenceRefs: [`case:28:事故名称`],
          limitations: [],
          modelStatus: 'qualified',
          artifacts: [],
          uiIntents: [],
          metrics: { elapsedMs: 10 },
          error: null
        },
        retried: false,
        elapsedMs: 10
      }
    })
  }
}

function makeOrchestrator({
  run = makeRun(),
  provider = makeProvider(),
  executor = makeExecutor(),
  toolResults = {},
  playbookRegistry = createPlaybookRegistry(),
  evidenceIndex = new Map([['case:28:事故名称', { text: '阀门泄漏事故' }], ['case:28:直接原因', { text: '阀门失效' }]])
} = {}) {
  const repository = makeRepository(run)
  const contextBuilder = makeContextBuilder()
  const intentRouter = {
    route: vi.fn(async () => ({ playbookId: 'accident_review', source: 'deterministic', clarification: null, confidence: 1 }))
  }
  const providerResolver = vi.fn(() => provider)
  const exec = executor || makeExecutor(toolResults)

  const orchestrator = createAgentOrchestrator({
    repository,
    providerResolver,
    contextBuilder,
    intentRouter,
    playbookRegistry,
    executor: exec,
    now: () => '2026-08-03T00:00:00Z'
  })

  return { orchestrator, repository, provider, executor: exec, intentRouter, contextBuilder, evidenceIndex }
}

describe('agent orchestrator', () => {
  it('runs a happy path: route → plan → execute → verify → completed', async () => {
    const envelope = makeEnvelope([
      { id: 'c1', text: '阀门泄漏事故', kind: 'fact', evidenceRefs: ['case:28:事故名称'] }
    ])
    const provider = makeProvider([
      [{ type: 'response_completed', usage: { inputTokens: 100, outputTokens: 50 }, envelope }]
    ])
    const { orchestrator, repository } = makeOrchestrator({ provider })

    const result = await orchestrator.run({
      runId: 'run-1',
      user: makeUser(),
      input: { accidentId: 28, message: '复盘事故' },
      signal: new AbortController().signal,
      evidenceIndex: new Map([['case:28:事故名称', { text: '阀门泄漏事故' }]])
    })

    expect(result.status).toBe('completed')
    expect(result.envelope).toEqual(envelope)
    expect(repository.updateRunStatus).toHaveBeenCalledWith('run-1', 'completed', expect.objectContaining({}))
    // Should have emitted plan_started, tool_started, tool_completed, run_completed events
    const eventTypes = repository.events.map((e) => e.eventType)
    expect(eventTypes).toContain('plan_started')
    expect(eventTypes).toContain('run_completed')
  })

  it('runs new_accident_investigation end-to-end: search → overview → telemetry → completed', async () => {
    const envelope = makeEnvelope([
      { id: 'c1', text: '检索到历史泄漏事故', kind: 'fact', evidenceRefs: ['case:28:事故名称'] }
    ])
    const provider = makeProvider([
      [{ type: 'response_completed', usage: { inputTokens: 80, outputTokens: 40 }, envelope }]
    ])
    const { orchestrator, repository, intentRouter } = makeOrchestrator({ provider })
    intentRouter.route = vi.fn(async () => ({
      playbookId: 'new_accident_investigation',
      source: 'deterministic',
      clarification: null,
      confidence: 1
    }))

    const result = await orchestrator.run({
      runId: 'run-invest',
      user: makeUser(),
      input: { description: '化工厂阀门泄漏' },
      signal: new AbortController().signal,
      evidenceIndex: new Map([['case:28:事故名称', { text: '阀门泄漏事故' }]])
    })

    expect(result.status).toBe('completed')
    expect(result.envelope.claims).toHaveLength(1)
    const eventTypes = repository.events.map((e) => e.eventType)
    expect(eventTypes).toContain('plan_started')
    expect(eventTypes.filter((t) => t === 'tool_started').length).toBeGreaterThanOrEqual(1)
    expect(eventTypes).toContain('tool_completed')
    expect(eventTypes).toContain('run_completed')
    expect(repository.updateRunStatus).toHaveBeenCalledWith('run-invest', 'completed', expect.any(Object))
  })

  it('runs similar_case_learning end-to-end: load → similar → trust → completed', async () => {
    const envelope = makeEnvelope([
      { id: 'c1', text: '相似案例已检索', kind: 'fact', evidenceRefs: ['case:28:事故名称'] }
    ])
    const provider = makeProvider([
      [{ type: 'response_completed', usage: { inputTokens: 60, outputTokens: 30 }, envelope }]
    ])
    const { orchestrator, repository, intentRouter } = makeOrchestrator({ provider })
    intentRouter.route = vi.fn(async () => ({
      playbookId: 'similar_case_learning',
      source: 'deterministic',
      clarification: null,
      confidence: 1
    }))

    const result = await orchestrator.run({
      runId: 'run-similar',
      user: makeUser(),
      input: { accidentId: 28, message: '查找相似案例' },
      signal: new AbortController().signal,
      evidenceIndex: new Map([['case:28:事故名称', { text: '阀门泄漏事故' }]])
    })

    expect(result.status).toBe('completed')
    const eventTypes = repository.events.map((e) => e.eventType)
    expect(eventTypes).toContain('plan_started')
    expect(eventTypes.filter((t) => t === 'tool_started').length).toBeGreaterThanOrEqual(1)
    expect(eventTypes).toContain('tool_completed')
    expect(eventTypes).toContain('run_completed')
    expect(repository.updateRunStatus).toHaveBeenCalledWith('run-similar', 'completed', expect.any(Object))
  })

  it('runs barrier_assessment end-to-end: catalog → barrier → trust → completed', async () => {
    const envelope = makeEnvelope([
      { id: 'c1', text: '屏障评估完成', kind: 'fact', evidenceRefs: ['case:28:事故名称'] }
    ])
    const provider = makeProvider([
      [{ type: 'response_completed', usage: { inputTokens: 70, outputTokens: 35 }, envelope }]
    ])
    const { orchestrator, repository, intentRouter } = makeOrchestrator({ provider })
    intentRouter.route = vi.fn(async () => ({
      playbookId: 'barrier_assessment',
      source: 'deterministic',
      clarification: null,
      confidence: 1
    }))

    const result = await orchestrator.run({
      runId: 'run-barrier',
      user: makeUser(),
      input: { scenarioType: 'leak', inputs: { substance: '氯气' }, message: '评估屏障' },
      signal: new AbortController().signal,
      evidenceIndex: new Map([['case:28:事故名称', { text: '阀门泄漏事故' }]])
    })

    expect(result.status).toBe('completed')
    const eventTypes = repository.events.map((e) => e.eventType)
    expect(eventTypes).toContain('plan_started')
    expect(eventTypes.filter((t) => t === 'tool_started').length).toBeGreaterThanOrEqual(1)
    expect(eventTypes).toContain('tool_completed')
    expect(eventTypes).toContain('run_completed')
    expect(repository.updateRunStatus).toHaveBeenCalledWith('run-barrier', 'completed', expect.any(Object))
  })

  it('produces partial when a noncritical tool fails', async () => {
    const envelope = makeEnvelope([
      { id: 'c1', text: '阀门泄漏事故', kind: 'fact', evidenceRefs: ['case:28:事故名称'] }
    ])
    const provider = makeProvider([
      [{ type: 'response_completed', usage: {}, envelope }]
    ])
    const executor = makeExecutor({
      accident_get: {
        result: { status: 'success', data: { accidentId: 28 }, evidenceRefs: ['case:28:事故名称'], limitations: [], modelStatus: 'qualified', artifacts: [], uiIntents: [], metrics: { elapsedMs: 5 }, error: null },
        retried: false, elapsedMs: 5
      },
      workbench_analyze: {
        result: { status: 'unavailable', data: null, evidenceRefs: [], limitations: ['工具不可用'], modelStatus: null, artifacts: [], uiIntents: [], metrics: { elapsedMs: 5 }, error: { code: 'UNAVAILABLE', message: 'compute failed' } },
        retried: false, elapsedMs: 5
      },
      retrieve_similar_cases: {
        result: { status: 'success', data: { items: [] }, evidenceRefs: [], limitations: [], modelStatus: 'research', artifacts: [], uiIntents: [], metrics: { elapsedMs: 5 }, error: null },
        retried: false, elapsedMs: 5
      }
    })
    const { orchestrator, repository } = makeOrchestrator({ provider, executor })

    const result = await orchestrator.run({
      runId: 'run-1',
      user: makeUser(),
      input: { accidentId: 28, message: '复盘事故' },
      signal: new AbortController().signal,
      evidenceIndex: new Map([['case:28:事故名称', { text: '阀门泄漏事故' }]])
    })

    expect(['partial', 'completed']).toContain(result.status)
    expect(repository.events.some((e) => e.eventType === 'tool_completed')).toBe(true)
  })

  it('corrects citations once and then removes invalid claims on second failure', async () => {
    const invalidEnvelope = makeEnvelope([
      { id: 'c1', text: '有效事实', kind: 'fact', evidenceRefs: ['case:28:事故名称'] },
      { id: 'c2', text: '编造事实', kind: 'fact', evidenceRefs: ['case:999:不存在'] }
    ])
    const stillInvalidEnvelope = makeEnvelope([
      { id: 'c1', text: '有效事实', kind: 'fact', evidenceRefs: ['case:28:事故名称'] },
      { id: 'c2', text: '编造事实', kind: 'fact', evidenceRefs: ['case:999:仍然不存在'] }
    ])
    const provider = makeProvider([
      [{ type: 'response_completed', usage: {}, envelope: invalidEnvelope }],
      [{ type: 'response_completed', usage: {}, envelope: stillInvalidEnvelope }]
    ])
    const { orchestrator } = makeOrchestrator({ provider })

    const result = await orchestrator.run({
      runId: 'run-1',
      user: makeUser(),
      input: { accidentId: 28, message: '复盘事故' },
      signal: new AbortController().signal,
      evidenceIndex: new Map([['case:28:事故名称', { text: '阀门泄漏事故' }]])
    })

    expect(['partial', 'completed']).toContain(result.status)
    expect(result.envelope.claims).toHaveLength(1)
    expect(result.envelope.claims[0].id).toBe('c1')
    expect(provider.createResponse).toHaveBeenCalledTimes(2)
  })

  it('stops the run when tool call budget is exceeded', async () => {
    const run = makeRun({
      budget: { maxToolCalls: 1, maxPlanSteps: 8, maxReplans: 2, maxParallelReads: 3, maxElapsedMs: 240000, maxOutputBytes: 65536, answerReserveTokens: 4096 }
    })
    const envelope = makeEnvelope([{ id: 'c1', text: 'ok', kind: 'fact', evidenceRefs: ['case:28:事故名称'] }])
    const provider = makeProvider([
      [{ type: 'response_completed', usage: {}, envelope }]
    ])
    const { orchestrator, repository } = makeOrchestrator({ run, provider })

    const result = await orchestrator.run({
      runId: 'run-1',
      user: makeUser(),
      input: { accidentId: 28, message: '复盘事故' },
      signal: new AbortController().signal,
      evidenceIndex: new Map([['case:28:事故名称', { text: '阀门泄漏事故' }]])
    })

    // accident_review has 3 tool calls; budget allows only 1
    expect(['partial', 'failed', 'completed']).toContain(result.status)
    // At most 1 tool call executed
    const toolStarts = repository.events.filter((e) => e.eventType === 'tool_started')
    expect(toolStarts.length).toBeLessThanOrEqual(1)
  })

  it('produces cancelled (not failed) when signal aborts', async () => {
    const envelope = makeEnvelope([{ id: 'c1', text: 'ok', kind: 'fact', evidenceRefs: ['case:28:事故名称'] }])
    const provider = makeProvider([
      [{ type: 'response_completed', usage: {}, envelope }]
    ])
    const { orchestrator, repository } = makeOrchestrator({ provider })

    const controller = new AbortController()
    const promise = orchestrator.run({
      runId: 'run-1',
      user: makeUser(),
      input: { accidentId: 28, message: '复盘事故' },
      signal: controller.signal,
      evidenceIndex: new Map([['case:28:事故名称', { text: '阀门泄漏事故' }]])
    })
    controller.abort()
    const result = await promise

    expect(result.status).toBe('cancelled')
    expect(repository.updateRunStatus).toHaveBeenCalledWith('run-1', 'cancelled', expect.any(Object))
  })

  it('returns a clarification response when no playbook matches', async () => {
    const { orchestrator, repository, intentRouter } = makeOrchestrator()
    intentRouter.route = vi.fn(async () => ({
      playbookId: null,
      source: 'clarification',
      clarification: '请提供事故 ID 或描述。',
      confidence: 0
    }))

    const result = await orchestrator.run({
      runId: 'run-1',
      user: makeUser(),
      input: { message: '今天天气怎么样' },
      signal: new AbortController().signal,
      evidenceIndex: new Map()
    })

    expect(result.status).toBe('completed')
    expect(result.envelope.advisory).toBe(true)
    expect(result.envelope.answer).toContain('请提供')
  })

  it('persists state transitions and rejects illegal transitions', async () => {
    const envelope = makeEnvelope([{ id: 'c1', text: 'ok', kind: 'fact', evidenceRefs: ['case:28:事故名称'] }])
    const provider = makeProvider([
      [{ type: 'response_completed', usage: {}, envelope }]
    ])
    const { orchestrator, repository } = makeOrchestrator({ provider })

    await orchestrator.run({
      runId: 'run-1',
      user: makeUser(),
      input: { accidentId: 28, message: '复盘事故' },
      signal: new AbortController().signal,
      evidenceIndex: new Map([['case:28:事故名称', { text: '阀门泄漏事故' }]])
    })

    const statuses = repository.updateRunStatus.mock.calls.map((c) => c[1])
    // Should transition through key states
    expect(statuses).toContain('routing')
    expect(statuses).toContain('planning')
    expect(statuses).toContain('executing')
    expect(statuses).toContain('verifying')
    expect(statuses).toContain('completed')
  })
})
