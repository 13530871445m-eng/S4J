import { describe, expect, it, vi } from 'vitest'
import { createAgentOrchestrator } from '../services/agent/orchestrator.js'
import { createPlaybookRegistry } from '../services/agent/playbookRegistry.js'

function makeRun(overrides = {}) {
  return {
    id: 'run-adv',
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
  return {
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

function okResult(overrides = {}) {
  return {
    result: {
      status: 'success',
      data: { ok: true },
      evidenceRefs: ['case:28:事故名称'],
      limitations: [],
      modelStatus: 'qualified',
      artifacts: [],
      uiIntents: [],
      metrics: { elapsedMs: 5 },
      error: null,
      ...overrides
    },
    retried: false,
    elapsedMs: 5
  }
}

function unavailableResult(reason = '工具不可用') {
  return {
    result: {
      status: 'unavailable',
      data: null,
      evidenceRefs: [],
      limitations: [reason],
      modelStatus: null,
      artifacts: [],
      uiIntents: [],
      metrics: { elapsedMs: 5 },
      error: { code: 'UNAVAILABLE', message: reason }
    },
    retried: false,
    elapsedMs: 5
  }
}

function makeExecutor(toolResults = {}) {
  return {
    execute: vi.fn(async ({ call }) => {
      const result = toolResults[call.toolName]
      if (typeof result === 'function') return result(call)
      if (result) return result
      return okResult()
    })
  }
}

function makeOrchestrator({
  playbookId,
  run = makeRun(),
  provider = makeProvider(),
  executor = makeExecutor(),
  toolResults = {}
} = {}) {
  const repository = makeRepository(run)
  const contextBuilder = makeContextBuilder()
  const intentRouter = {
    route: vi.fn(async () => ({ playbookId, source: 'deterministic', clarification: null, confidence: 1 }))
  }
  const providerResolver = vi.fn(() => provider)
  const exec = executor || makeExecutor(toolResults)

  const orchestrator = createAgentOrchestrator({
    repository,
    providerResolver,
    contextBuilder,
    intentRouter,
    playbookRegistry: createPlaybookRegistry(),
    executor: exec,
    now: () => '2026-08-03T00:00:00Z'
  })

  return { orchestrator, repository, provider, executor: exec, intentRouter, contextBuilder }
}

describe('agent advanced playbooks', () => {
  it('registers root_cause_review and classification_check with conditional research nodes', () => {
    const registry = createPlaybookRegistry()
    const ids = registry.list().map((p) => p.id)
    expect(ids).toEqual(expect.arrayContaining(['root_cause_review', 'classification_check']))

    const rootCause = registry.get('root_cause_review')
    expect(rootCause.allowedTools).toEqual(expect.arrayContaining([
      'accident_get',
      'workbench_analyze',
      'bn_inference',
      'causal_counterfactual',
      'retrieve_similar_cases'
    ]))
    const plan = rootCause.buildPlan({ accidentId: 28 })
    const bn = plan.find((n) => n.tool === 'bn_inference')
    const cf = plan.find((n) => n.tool === 'causal_counterfactual')
    expect(bn.conditional).toBe(true)
    expect(cf.conditional).toBe(true)
    // non-research nodes must not be conditional
    expect(plan.find((n) => n.tool === 'accident_get').conditional).toBeUndefined()

    const cls = registry.get('classification_check')
    const compare = cls.buildPlan({ accidentId: 28 }).find((n) => n.tool === 'semantic_compare_texts')
    expect(compare.conditional).toBe(true)
  })

  it('root_cause_review skips unavailable research nodes and records limitations, ending completed', async () => {
    const envelope = makeEnvelope([
      { id: 'c1', text: '阀门泄漏事故', kind: 'fact', evidenceRefs: ['case:28:事故名称'] }
    ])
    const provider = makeProvider([
      [{ type: 'response_completed', usage: { inputTokens: 100, outputTokens: 50 }, envelope }]
    ])
    const executor = makeExecutor({
      accident_get: okResult({ data: { accidentId: 28 } }),
      workbench_analyze: okResult(),
      bn_inference: unavailableResult('贝叶斯推理模型不可用'),
      causal_counterfactual: unavailableResult('因果反事实模型不可用'),
      retrieve_similar_cases: okResult({ modelStatus: 'research' })
    })
    const { orchestrator, repository } = makeOrchestrator({
      playbookId: 'root_cause_review',
      provider,
      executor
    })

    const result = await orchestrator.run({
      runId: 'run-adv',
      user: makeUser(),
      input: { accidentId: 28, message: '深度根因复盘' },
      signal: new AbortController().signal,
      evidenceIndex: new Map([['case:28:事故名称', { text: '阀门泄漏事故' }]])
    })

    expect(result.status).toBe('completed')
    // skipped research nodes must not produce a failed status
    expect(result.status).not.toBe('failed')
    // limitations merged into the final envelope
    const limitationText = result.envelope.limitations.join('|')
    expect(limitationText).toContain('贝叶斯')
    expect(limitationText).toContain('因果反事实')
    // tool_skipped events emitted for each skipped conditional node
    const skipped = repository.events.filter((e) => e.eventType === 'tool_skipped')
    expect(skipped.length).toBe(2)
    // trust must not be high because research tool chain is involved
    expect(['low', 'medium']).toContain(result.trust.level)
  })

  it('root_cause_review caps trust at medium when research tools succeed', async () => {
    const envelope = makeEnvelope([
      { id: 'c1', text: '阀门泄漏事故', kind: 'fact', evidenceRefs: ['case:28:事故名称'] }
    ])
    const provider = makeProvider([
      [{ type: 'response_completed', usage: {}, envelope }]
    ])
    const executor = makeExecutor({
      accident_get: okResult({ data: { accidentId: 28 } }),
      workbench_analyze: okResult(),
      bn_inference: okResult({ modelStatus: 'research' }),
      causal_counterfactual: okResult({ modelStatus: 'research' }),
      retrieve_similar_cases: okResult({ modelStatus: 'research' })
    })
    const { orchestrator } = makeOrchestrator({ playbookId: 'root_cause_review', provider, executor })

    const result = await orchestrator.run({
      runId: 'run-adv',
      user: makeUser(),
      input: { accidentId: 28, message: '深度根因复盘' },
      signal: new AbortController().signal,
      evidenceIndex: new Map([['case:28:事故名称', { text: '阀门泄漏事故' }]])
    })

    expect(result.status).toBe('completed')
    // research model status caps trust at medium, never high
    expect(result.trust.level).toBe('medium')
    expect(result.trust.modelReleaseStatus).toBe('research')
  })

  it('classification_check runs end-to-end and skips semantic compare when unavailable', async () => {
    const envelope = makeEnvelope([
      { id: 'c1', text: '类别核对完成', kind: 'fact', evidenceRefs: ['case:28:事故名称'] }
    ])
    const provider = makeProvider([
      [{ type: 'response_completed', usage: {}, envelope }]
    ])
    const executor = makeExecutor({
      accident_get: okResult({ data: { accidentId: 28 } }),
      workbench_overview: okResult(),
      retrieve_similar_cases: okResult({ modelStatus: 'research' }),
      semantic_compare_texts: unavailableResult('语义比对服务不可用')
    })
    const { orchestrator, repository } = makeOrchestrator({
      playbookId: 'classification_check',
      provider,
      executor
    })

    const result = await orchestrator.run({
      runId: 'run-cls',
      user: makeUser(),
      input: { accidentId: 28, message: '核对事故类别' },
      signal: new AbortController().signal,
      evidenceIndex: new Map([['case:28:事故名称', { text: '阀门泄漏事故' }]])
    })

    expect(result.status).toBe('completed')
    expect(result.status).not.toBe('failed')
    const skipped = repository.events.filter((e) => e.eventType === 'tool_skipped')
    expect(skipped.length).toBe(1)
    expect(result.envelope.limitations.join('|')).toContain('语义比对')
    expect(['low', 'medium']).toContain(result.trust.level)
  })

  it('a non-conditional node that is unavailable still counts as a failed dependency path', async () => {
    // classification_check's accident_get is non-conditional; if it fails, the run
    // must not silently succeed via the conditional-skip path.
    const envelope = makeEnvelope([
      { id: 'c1', text: 'ok', kind: 'fact', evidenceRefs: ['case:28:事故名称'] }
    ])
    const provider = makeProvider([
      [{ type: 'response_completed', usage: {}, envelope }]
    ])
    const executor = makeExecutor({
      accident_get: unavailableResult('事故服务不可用')
    })
    const { orchestrator, repository } = makeOrchestrator({
      playbookId: 'classification_check',
      provider,
      executor
    })

    const result = await orchestrator.run({
      runId: 'run-cls-fail',
      user: makeUser(),
      input: { accidentId: 28, message: '核对事故类别' },
      signal: new AbortController().signal,
      evidenceIndex: new Map()
    })

    // non-conditional unavailable node must not be silently skipped
    expect(repository.events.filter((e) => e.eventType === 'tool_skipped').length).toBe(0)
    // trust reflects the failure (low), not a fabricated pass
    expect(['low', 'partial']).toContain(result.trust.level)
    expect(result.trust.level).not.toBe('high')
  })
})