import { describe, expect, it, vi } from 'vitest'
import { createToolExecutor } from '../services/agent/toolExecutor.js'
import { createToolRegistry } from '../services/agent/toolRegistry.js'
import { READ_EXECUTION, COMPUTE_EXECUTION, ok, unavailable } from '../services/agent/tools/toolHelpers.js'
import { AgentError, AGENT_ERROR_CODES } from '../services/agent/errors.js'

function makeRegistryWithTools(tools = []) {
  const registry = createToolRegistry()
  for (const tool of tools) registry.register(tool)
  return registry
}

function makeSessions() {
  const events = []
  return {
    events,
    appendEvent: vi.fn((runId, eventType, payload) => {
      const seq = events.filter((e) => e.runId === runId).length + 1
      const entry = { runId, sequence: seq, eventType, payload, createdAt: '2026-08-03T00:00:00Z' }
      events.push(entry)
      return entry
    })
  }
}

function makeAudit() {
  return { write: vi.fn(() => ({})) }
}

function makePolicy(overrides = {}) {
  return {
    authorize: vi.fn(({ user, toolName, allowedTools }) => ({
      allowed: true,
      requiresConfirmation: false,
      reason: null,
      tool: { name: toolName, permission: 'workbench.read', risk: 'read', version: '1.0.0' },
      decidedAt: '2026-08-03T00:00:00Z',
      ...overrides
    })),
    authorizeOrThrow: vi.fn((input) => {
      const decision = {
        allowed: true,
        requiresConfirmation: false,
        reason: null,
        tool: { name: input.toolName, permission: 'workbench.read', risk: 'read', version: '1.0.0' },
        decidedAt: '2026-08-03T00:00:00Z',
        ...overrides
      }
      if (!decision.allowed) {
        throw new AgentError(AGENT_ERROR_CODES.PERMISSION_DENIED, decision.reason || 'denied', { statusCode: 403 })
      }
      return decision
    })
  }
}

const run = { id: 'run-1', sessionId: 'sess-1' }
const user = { id: 'user-1', permissions: ['agent.use', 'workbench.read', 'analysis.run', 'monitor.read'] }
const baseBudget = { maxToolCalls: 12, maxOutputBytes: 65536, maxElapsedMs: 240000 }

function makeReadTool(name, handler, { maxRetries = 1 } = {}) {
  return {
    name,
    version: '1.0.0',
    description: `read tool ${name}`,
    inputSchema: { type: 'object', properties: { accidentId: { type: 'integer' } }, additionalProperties: false },
    outputSchema: { type: 'object' },
    permission: 'workbench.read',
    risk: 'read',
    execution: { ...READ_EXECUTION, maxRetries, timeoutMs: 1000 },
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler
  }
}

function makeComputeTool(name, handler, { maxRetries = 0 } = {}) {
  return {
    name,
    version: '1.0.0',
    description: `compute tool ${name}`,
    inputSchema: { type: 'object', properties: { accidentId: { type: 'integer' } }, additionalProperties: false },
    outputSchema: { type: 'object' },
    permission: 'analysis.run',
    risk: 'compute',
    execution: { ...COMPUTE_EXECUTION, maxRetries, timeoutMs: 1000 },
    confirmation: 'never',
    egress: 'local-only',
    availability: 'production',
    handler
  }
}

describe('agent tool executor', () => {
  it('executes an allowed read tool, persists tool_started and tool_completed, and writes audit', async () => {
    const handler = vi.fn(async () => ok({ ok: true }))
    const registry = makeRegistryWithTools([makeReadTool('accident_get', handler)])
    const sessions = makeSessions()
    const audit = makeAudit()
    const policy = makePolicy()
    const executor = createToolExecutor({ registry, policy, sessions, audit, now: () => '2026-08-03T00:00:00Z' })

    const outcome = await executor.execute({
      run,
      user,
      call: { id: 'call-1', toolName: 'accident_get', args: { accidentId: 28 } },
      allowedTools: ['accident_get'],
      signal: new AbortController().signal,
      budget: baseBudget
    })

    expect(outcome.result.status).toBe('success')
    expect(handler).toHaveBeenCalledTimes(1)
    expect(sessions.appendEvent).toHaveBeenCalledWith('run-1', 'tool_started', expect.objectContaining({ callId: 'call-1', toolName: 'accident_get' }))
    expect(sessions.appendEvent).toHaveBeenCalledWith('run-1', 'tool_completed', expect.objectContaining({ callId: 'call-1', status: 'success' }))
    expect(audit.write).toHaveBeenCalledTimes(1)
    expect(audit.write).toHaveBeenCalledWith(expect.objectContaining({
      action: 'agent.tool.call',
      outcome: 'success',
      details: expect.objectContaining({ tool: 'accident_get', risk: 'read' })
    }))
    expect(audit.write.mock.calls[0][0].details.rawOutput).toBeUndefined()
  })

  it('denies execution when policy rejects with missing permission', async () => {
    const handler = vi.fn(async () => ok({ ok: true }))
    const registry = makeRegistryWithTools([makeReadTool('accident_get', handler)])
    const sessions = makeSessions()
    const audit = makeAudit()
    const policy = makePolicy({
      allowed: false,
      reason: 'missing-permission:workbench.read',
      tool: null
    })
    policy.authorizeOrThrow = vi.fn(() => {
      throw new AgentError(AGENT_ERROR_CODES.PERMISSION_DENIED, 'missing-permission:workbench.read', { statusCode: 403 })
    })
    const executor = createToolExecutor({ registry, policy, sessions, audit, now: () => '2026-08-03T00:00:00Z' })

    const outcome = await executor.execute({
      run,
      user,
      call: { id: 'call-1', toolName: 'accident_get', args: { accidentId: 28 } },
      allowedTools: ['accident_get'],
      signal: new AbortController().signal,
      budget: baseBudget
    })

    expect(outcome.result.status).toBe('unavailable')
    expect(handler).not.toHaveBeenCalled()
    expect(outcome.result.error.code).toBe(AGENT_ERROR_CODES.PERMISSION_DENIED)
  })

  it('aborts with timeout when the handler exceeds the tool timeoutMs', async () => {
    const handler = vi.fn(async ({ signal: toolSignal }) => {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 5000)
        if (toolSignal) toolSignal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('aborted')) })
      })
      return ok({ ok: true })
    })
    const registry = makeRegistryWithTools([makeReadTool('slow_tool', handler)])
    const sessions = makeSessions()
    const audit = makeAudit()
    const policy = makePolicy()
    const executor = createToolExecutor({ registry, policy, sessions, audit, now: () => '2026-08-03T00:00:00Z' })

    const outcome = await executor.execute({
      run,
      user,
      call: { id: 'call-1', toolName: 'slow_tool', args: { accidentId: 28 } },
      allowedTools: ['slow_tool'],
      signal: new AbortController().signal,
      budget: baseBudget
    })

    expect(outcome.result.status).toBe('unavailable')
    expect(outcome.result.error.code).toBe(AGENT_ERROR_CODES.TOOL_TIMEOUT)
  })

  it('truncates results larger than maxOutputBytes and keeps evidence/metadata', async () => {
    const big = 'x'.repeat(100 * 1024)
    const handler = vi.fn(async () => ok({ huge: big }, { evidenceRefs: ['case:28:直接原因'] }))
    const tool = makeReadTool('big_tool', handler)
    // Override maxOutputBytes to a small value for this test
    tool.execution = { ...tool.execution, maxOutputBytes: 2048 }
    const registry = makeRegistryWithTools([tool])
    const sessions = makeSessions()
    const audit = makeAudit()
    const policy = makePolicy()
    const executor = createToolExecutor({ registry, policy, sessions, audit, now: () => '2026-08-03T00:00:00Z' })

    const outcome = await executor.execute({
      run,
      user,
      call: { id: 'call-1', toolName: 'big_tool', args: { accidentId: 28 } },
      allowedTools: ['big_tool'],
      signal: new AbortController().signal,
      budget: { ...baseBudget, maxOutputBytes: 2048 }
    })

    expect(outcome.result.status).toBe('success')
    expect(outcome.result.data.truncated).toBe(true)
    expect(outcome.result.data.byteLength).toBeGreaterThan(2048)
    expect(outcome.result.evidenceRefs).toContain('case:28:直接原因')
  })

  it('retries idempotent read tools once on failure then succeeds', async () => {
    let calls = 0
    const handler = vi.fn(async () => {
      calls += 1
      if (calls === 1) throw new Error('transient')
      return ok({ attempt: calls })
    })
    const registry = makeRegistryWithTools([makeReadTool('flaky_read', handler, { maxRetries: 1 })])
    const sessions = makeSessions()
    const audit = makeAudit()
    const policy = makePolicy()
    const executor = createToolExecutor({ registry, policy, sessions, audit, now: () => '2026-08-03T00:00:00Z' })

    const outcome = await executor.execute({
      run,
      user,
      call: { id: 'call-1', toolName: 'flaky_read', args: { accidentId: 28 } },
      allowedTools: ['flaky_read'],
      signal: new AbortController().signal,
      budget: baseBudget
    })

    expect(outcome.result.status).toBe('success')
    expect(handler).toHaveBeenCalledTimes(2)
    expect(outcome.retried).toBe(true)
  })

  it('does not retry compute tools with maxRetries:0', async () => {
    const handler = vi.fn(async () => { throw new Error('compute failed') })
    const registry = makeRegistryWithTools([makeComputeTool('hard_compute', handler, { maxRetries: 0 })])
    const sessions = makeSessions()
    const audit = makeAudit()
    const policy = makePolicy({ tool: { name: 'hard_compute', permission: 'analysis.run', risk: 'compute', version: '1.0.0' } })
    const executor = createToolExecutor({ registry, policy, sessions, audit, now: () => '2026-08-03T00:00:00Z' })

    const outcome = await executor.execute({
      run,
      user,
      call: { id: 'call-1', toolName: 'hard_compute', args: { accidentId: 28 } },
      allowedTools: ['hard_compute'],
      signal: new AbortController().signal,
      budget: baseBudget
    })

    expect(outcome.result.status).toBe('unavailable')
    expect(handler).toHaveBeenCalledTimes(1)
    expect(outcome.retried).toBe(false)
  })

  it('rejects invalid tool args using the tool input schema', async () => {
    const handler = vi.fn(async () => ok({ ok: true }))
    const registry = makeRegistryWithTools([makeReadTool('accident_get', handler)])
    const sessions = makeSessions()
    const audit = makeAudit()
    const policy = makePolicy()
    const executor = createToolExecutor({ registry, policy, sessions, audit, now: () => '2026-08-03T00:00:00Z' })

    const outcome = await executor.execute({
      run,
      user,
      call: { id: 'call-1', toolName: 'accident_get', args: { unexpected: true } },
      allowedTools: ['accident_get'],
      signal: new AbortController().signal,
      budget: baseBudget
    })

    expect(outcome.result.status).toBe('unavailable')
    expect(outcome.result.error.code).toBe(AGENT_ERROR_CODES.TOOL_INPUT_INVALID)
    expect(handler).not.toHaveBeenCalled()
  })

  it('cancels execution when the run signal aborts', async () => {
    const handler = vi.fn(async ({ signal: toolSignal }) => {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 5000)
        if (toolSignal) toolSignal.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('aborted')) })
      })
      return ok({ ok: true })
    })
    const registry = makeRegistryWithTools([makeReadTool('cancel_tool', handler)])
    const sessions = makeSessions()
    const audit = makeAudit()
    const policy = makePolicy()
    const executor = createToolExecutor({ registry, policy, sessions, audit, now: () => '2026-08-03T00:00:00Z' })

    const controller = new AbortController()
    const promise = executor.execute({
      run,
      user,
      call: { id: 'call-1', toolName: 'cancel_tool', args: { accidentId: 28 } },
      allowedTools: ['cancel_tool'],
      signal: controller.signal,
      budget: baseBudget
    })
    controller.abort()
    const outcome = await promise

    expect(outcome.result.status).toBe('unavailable')
    expect(outcome.result.error.code).toBe(AGENT_ERROR_CODES.RUN_CANCELLED)
  })
})
