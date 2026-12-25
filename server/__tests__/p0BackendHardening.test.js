import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ReadableStream } from 'node:stream/web'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { createRuntime, SQLITE_BUSY_TIMEOUT_MS } from '../applicationRuntime.js'
import { createAgentOrchestrator } from '../services/agent/orchestrator.js'
import { createPlaybookRegistry } from '../services/agent/playbookRegistry.js'
import { createOpenAiChatCompletionsProvider } from '../services/agent/provider/openaiChatCompletions.js'
import { createOpenAiResponsesProvider } from '../services/agent/provider/openaiResponses.js'
import { createOllamaProvider } from '../services/agent/provider/ollama.js'
import { createAiResponses } from '../services/ai/responses.js'
import { AGENT_ERROR_CODES } from '../services/agent/errors.js'

const tempDirs = []
const runtimesToClose = []

function makeTempDir(prefix) {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (runtimesToClose.length > 0) {
    try { runtimesToClose.pop().close() } catch { /* ignore */ }
  }
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop(), { recursive: true, force: true })
  }
})

function makeChatSSEResponse(chunks) {
  const lines = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}`)
  lines.push('data: [DONE]')
  const body = lines.join('\n\n') + '\n\n'
  const encoder = new TextEncoder()
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(body))
        controller.close()
      }
    }),
    json: () => Promise.resolve({})
  }
}

function makeResponsesSSEResponse(frames) {
  const body = frames.map((f) => `event: ${f.event}\ndata: ${JSON.stringify(f.data)}`).join('\n\n') + '\n\n'
  const encoder = new TextEncoder()
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(body))
        controller.close()
      }
    }),
    json: () => Promise.resolve({})
  }
}

function makeHttpReq({ method = 'GET', url = '/api/health', headers = {}, body = null } = {}) {
  const listeners = new Map()
  const raw = body == null ? '' : JSON.stringify(body)
  return {
    method,
    url,
    headers: { host: '127.0.0.1:3030', ...headers },
    socket: { remoteAddress: '127.0.0.1', encrypted: false },
    on(event, fn) {
      listeners.set(event, fn)
      if (event === 'end') {
        queueMicrotask(() => {
          if (raw && listeners.has('data')) listeners.get('data')(Buffer.from(raw, 'utf8'))
          listeners.get('end')?.()
        })
      }
    },
    destroy() {}
  }
}

function makeHttpRes(req) {
  let resolveDone
  const done = new Promise((resolve) => { resolveDone = resolve })
  const headers = {}
  const res = {
    req,
    statusCode: 200,
    headers,
    bodyText: '',
    setHeader(name, value) {
      headers[String(name).toLowerCase()] = value
    },
    writeHead(statusCode, hdrs = {}) {
      this.statusCode = statusCode
      for (const [k, v] of Object.entries(hdrs)) {
        headers[String(k).toLowerCase()] = v
      }
    },
    end(chunk) {
      if (chunk) this.bodyText += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk)
      resolveDone()
    },
    done,
    json() {
      return this.bodyText ? JSON.parse(this.bodyText) : null
    }
  }
  return res
}

describe('P0 cold-DB runtime, dynamic provider refresh, and secret migration', () => {
  it('bootstraps a brand-new isolated SQLite DB with busy_timeout=5000, agent schema, private cache headers, and hot provider test', async () => {
    const dir = makeTempDir('s4j-p0-cold-')
    const dbPath = path.join(dir, 'cold.sqlite')
    const mockFetch = vi.fn(async () => makeChatSSEResponse([
      { choices: [{ index: 0, delta: { content: 'OK' } }] },
      { choices: [{ index: 0, finish_reason: 'stop' }] }
    ]))

    const runtime = createRuntime({
      databasePath: dbPath,
      dataDir: path.join(dir, 'data'),
      workspaceSnapshotPath: path.join(dir, 'nonexistent-accidents.json'),
      skipBootstrapSeed: true,
      localMode: true,
      analysisPrewarmLimit: 0,
      env: {
        ...process.env,
        S4J_LOCAL_MODE: 'true',
        S4J_MASTER_KEY: '0123456789abcdef0123456789abcdef'
      },
      fetchImpl: mockFetch
    })
    runtimesToClose.push(runtime)
    await runtime.ready

    // 1. PRAGMA busy_timeout = 5000
    const timeoutRow = runtime.db.prepare('PRAGMA busy_timeout').get()
    expect(timeoutRow.timeout ?? timeoutRow.busy_timeout).toBe(SQLITE_BUSY_TIMEOUT_MS)

    // 2. Agent tables and telemetry tables exist on cold DB
    const tables = runtime.db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)
    expect(tables).toContain('agent_sessions')
    expect(tables).toContain('agent_provider_profiles')
    expect(tables).toContain('telemetry_samples')
    expect(tables).toContain('warning_events')

    // 3. Authenticated GET /api/workbench/overview returns private, no-cache (never public)
    const overviewReq = makeHttpReq({ method: 'GET', url: '/api/workbench/overview' })
    const overviewRes = makeHttpRes(overviewReq)
    await runtime.handleRequest(overviewReq, overviewRes)
    await overviewRes.done
    expect(overviewRes.statusCode).toBe(200)
    expect(overviewRes.headers['cache-control']).toBe('private, no-cache')

    // Extract local-mode session cookie + CSRF token via /api/auth/me
    const cookieHeader = String(overviewRes.headers['set-cookie'] || '').split(';')[0]
    const meReq = makeHttpReq({ method: 'GET', url: '/api/auth/me', headers: { cookie: cookieHeader } })
    const meRes = makeHttpRes(meReq)
    await runtime.handleRequest(meReq, meRes)
    await meRes.done
    expect(meRes.statusCode).toBe(200)
    const csrfToken = meRes.json().csrfToken

    // 4. Cold-DB /api/agent/sessions and /api/domains/special-gas/materials succeed
    const sessionsReq = makeHttpReq({ method: 'GET', url: '/api/agent/sessions', headers: { cookie: cookieHeader } })
    const sessionsRes = makeHttpRes(sessionsReq)
    await runtime.handleRequest(sessionsReq, sessionsRes)
    await sessionsRes.done
    expect(sessionsRes.statusCode).toBe(200)
    expect(sessionsRes.json()).toEqual({ items: [] })

    const sgReq = makeHttpReq({ method: 'GET', url: '/api/domains/special-gas/materials', headers: { cookie: cookieHeader } })
    const sgRes = makeHttpRes(sgReq)
    await runtime.handleRequest(sgReq, sgRes)
    await sgRes.done
    expect(sgRes.statusCode).toBe(200)

    // 5. Newly created provider is immediately discoverable and testable via /api/ai/providers/:id/test
    const createReq = makeHttpReq({
      method: 'POST',
      url: '/api/ai/providers',
      headers: { cookie: cookieHeader, 'x-csrf-token': csrfToken, 'content-type': 'application/json' },
      body: {
        name: 'Hot OpenAI Chat',
        providerType: 'openai-chat',
        baseUrl: 'https://api.example.invalid/v1',
        model: 'gpt-4o-mini',
        apiKey: 'sk-hot-refresh-key-12345',
        isPrimary: true
      }
    })
    const createRes = makeHttpRes(createReq)
    await runtime.handleRequest(createReq, createRes)
    await createRes.done
    expect(createRes.statusCode).toBe(201)
    const providerId = createRes.json().id

    const testReq = makeHttpReq({
      method: 'POST',
      url: `/api/ai/providers/${providerId}/test`,
      headers: { cookie: cookieHeader, 'x-csrf-token': csrfToken }
    })
    const testRes = makeHttpRes(testReq)
    await runtime.handleRequest(testReq, testRes)
    await testRes.done
    expect(testRes.statusCode).toBe(200)
    expect(testRes.json()).toMatchObject({
      reachable: true,
      providerId,
      model: 'gpt-4o-mini'
    })
    expect(mockFetch).toHaveBeenCalledOnce()

    // 6. Unregistered /api/* returns 403 fail-closed even for local-admin
    const unknownReq = makeHttpReq({ method: 'GET', url: '/api/unregistered-probe', headers: { cookie: cookieHeader } })
    const unknownRes = makeHttpRes(unknownReq)
    await runtime.handleRequest(unknownReq, unknownRes)
    await unknownRes.done
    expect(unknownRes.statusCode).toBe(403)
    expect(unknownRes.json()).toMatchObject({ code: 'PERMISSION_DENIED' })
  })

  it('migrates plaintext legacy ai_config apiKey into encrypted agent_provider_profiles on startup', async () => {
    const dir = makeTempDir('s4j-p0-migrate-')
    const dbPath = path.join(dir, 'legacy.sqlite')

    // Pre-populate legacy ai_config with plaintext apiKey
    const seedDb = new DatabaseSync(dbPath)
    seedDb.exec(`
      CREATE TABLE ai_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `)
    seedDb.prepare('INSERT INTO ai_config (id, payload, updated_at) VALUES (1, ?, ?)').run(
      JSON.stringify({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o', apiKey: 'sk-legacy-plaintext-999999' }),
      '2026-01-01T00:00:00.000Z'
    )
    seedDb.close()

    const runtime = createRuntime({
      databasePath: dbPath,
      dataDir: path.join(dir, 'data'),
      skipBootstrapSeed: true,
      localMode: false,
      analysisPrewarmLimit: 0,
      env: {
        ...process.env,
        S4J_MASTER_KEY: 'fedcba9876543210fedcba9876543210'
      }
    })
    runtimesToClose.push(runtime)

    const aiConfigRow = JSON.parse(runtime.db.prepare('SELECT payload FROM ai_config WHERE id = 1').get().payload)
    expect(aiConfigRow.apiKey).toBeUndefined()
    const profiles = runtime.agentFoundation.providerRepo.listProfiles()
    expect(profiles.some((p) => p.isPrimary && p.secretRef.startsWith('encrypted-db:'))).toBe(true)
  })

  it('fixes the broken traceProjection.js dynamic import in composeFoundation scenario_trace_evaluate', async () => {
    const dir = makeTempDir('s4j-p0-trace-')
    const runtime = createRuntime({
      databasePath: path.join(dir, 'trace.sqlite'),
      dataDir: path.join(dir, 'data'),
      skipBootstrapSeed: true,
      localMode: false,
      analysisPrewarmLimit: 0
    })
    runtimesToClose.push(runtime)

    const traceTool = runtime.agentFoundation.executor
    expect(traceTool).toBeDefined()
    // Invoke scenario_trace_evaluate directly via the registered tool registry through executor
    const outcome = await runtime.agentFoundation.executor.execute({
      run: { id: 'run-trace-check', sessionId: 'sess-trace-check' },
      user: { id: 'u1', permissions: ['analysis.run'] },
      call: {
        id: 'call-trace-1',
        toolName: 'scenario_trace_evaluate',
        args: { scenarioType: '泄漏', inputs: { observedAccidentTypes: ['泄漏'] } }
      },
      allowedTools: ['scenario_trace_evaluate'],
      signal: new AbortController().signal,
      budget: {}
    })
    // Must not fail with ERR_MODULE_NOT_FOUND for traceProjection.js
    expect(String(outcome.result.error?.message || '')).not.toContain('traceProjection')
  })
})

describe('P0 streaming envelope assembly, transport egress sanitization, and fetch timeouts', () => {
  it('assembles event.envelope from streamed text_delta chunks in chat completions and responses providers', async () => {
    const jsonEnvelope = JSON.stringify({
      answer: '已识别直接原因为阀门密封失效。',
      claims: [{ id: 'c1', text: '阀门密封失效', kind: 'fact', evidenceRefs: ['case:28:事故名称'] }],
      limitations: [],
      advisory: false
    })
    const half = Math.floor(jsonEnvelope.length / 2)

    const chatFetch = vi.fn(async () => makeChatSSEResponse([
      { choices: [{ index: 0, delta: { content: '```json\n' + jsonEnvelope.slice(0, half) } }] },
      { choices: [{ index: 0, delta: { content: jsonEnvelope.slice(half) + '\n```' } }] },
      { choices: [{ index: 0, finish_reason: 'stop' }] }
    ]))
    const chatProvider = createOpenAiChatCompletionsProvider({
      profile: { id: 'p-chat', providerType: 'openai-chat', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
      apiKey: 'sk-test-key',
      fetchImpl: chatFetch
    })
    const chatEvents = []
    for await (const ev of chatProvider.createResponse({ messages: [{ role: 'user', content: 'hi' }], tools: [] })) {
      chatEvents.push(ev)
    }
    const chatCompleted = chatEvents.find((e) => e.type === 'response_completed')
    expect(chatCompleted?.envelope).toMatchObject({
      answer: '已识别直接原因为阀门密封失效。',
      claims: [expect.objectContaining({ id: 'c1', evidenceRefs: ['case:28:事故名称'] })]
    })

    const responsesFetch = vi.fn(async () => makeResponsesSSEResponse([
      { event: 'response.output_text.delta', data: { type: 'response.output_text.delta', delta: jsonEnvelope.slice(0, half) } },
      { event: 'response.output_text.delta', data: { type: 'response.output_text.delta', delta: jsonEnvelope.slice(half) } },
      { event: 'response.completed', data: { type: 'response.completed', response: { usage: { input_tokens: 12, output_tokens: 8 } } } }
    ]))
    const responsesProvider = createOpenAiResponsesProvider({
      profile: { id: 'p-resp', providerType: 'openai-responses', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
      apiKey: 'sk-test-key',
      fetchImpl: responsesFetch
    })
    const respEvents = []
    for await (const ev of responsesProvider.createResponse({ messages: [{ role: 'user', content: 'hi' }], tools: [] })) {
      respEvents.push(ev)
    }
    const respCompleted = respEvents.find((e) => e.type === 'response_completed')
    expect(respCompleted?.envelope).toMatchObject({
      answer: '已识别直接原因为阀门密封失效。',
      claims: [expect.objectContaining({ id: 'c1' })]
    })
  })

  it('runs AgentOrchestrator end-to-end with real Ollama SSE text_delta without provider-returned-no-envelope', async () => {
    const streamedEnvelope = JSON.stringify({
      answer: '根据证据，事故 28 为阀门泄漏事故。',
      claims: [{ id: 'c1', text: '阀门泄漏事故', kind: 'fact', evidenceRefs: ['case:28:事故名称'] }],
      limitations: [],
      advisory: false
    })
    const fetchImpl = vi.fn(async () => makeChatSSEResponse([
      { choices: [{ index: 0, delta: { content: streamedEnvelope.slice(0, 20) } }] },
      { choices: [{ index: 0, delta: { content: streamedEnvelope.slice(20) } }] },
      { choices: [{ index: 0, finish_reason: 'stop' }] }
    ]))
    const ollama = createOllamaProvider({
      profile: { id: 'ollama-local', providerType: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' },
      apiKey: '',
      fetchImpl
    })

    let status = 'received'
    const orchestrator = createAgentOrchestrator({
      repository: {
        getOwnedRun: () => ({ id: 'run-ollama', sessionId: 'sess-1', status, budget: {} }),
        updateRunStatus: (_id, next) => { status = next },
        appendEvent: () => ({})
      },
      providerResolver: () => ollama,
      contextBuilder: { build: async () => ({ messages: [], budget: {} }) },
      intentRouter: { route: async () => ({ playbookId: 'accident_review', confidence: 1 }) },
      playbookRegistry: createPlaybookRegistry(),
      executor: {
        execute: async () => ({
          result: {
            status: 'success',
            data: { accidentId: 28, 事故名称: '阀门泄漏事故' },
            evidenceRefs: ['case:28:事故名称'],
            limitations: [],
            modelStatus: 'qualified',
            artifacts: [],
            uiIntents: [],
            metrics: { elapsedMs: 1 },
            error: null
          }
        })
      }
    })

    const result = await orchestrator.run({
      runId: 'run-ollama',
      user: { id: 'user-1', permissions: ['agent.use', 'workbench.read', 'analysis.run'] },
      input: { accidentId: 28, message: '复盘事故 28' },
      signal: new AbortController().signal,
      evidenceIndex: new Map([['case:28:事故名称', { text: '阀门泄漏事故' }]])
    })

    expect(result.status).toBe('completed')
    expect(result.envelope.answer).toContain('阀门泄漏事故')
    expect(result.envelope.limitations).not.toContain('provider-returned-no-envelope')
    expect(result.envelope.claims).toHaveLength(1)
  })

  it('redacts sensitive fields in transport for cloud providers and in legacy services/ai/responses.js, and blocks under cloud-blocked', async () => {
    const capturedBodies = []
    const fetchImpl = vi.fn(async (_url, init) => {
      capturedBodies.push(init.body)
      return makeChatSSEResponse([
        { choices: [{ index: 0, delta: { content: '{"summary":"ok"}' } }] },
        { choices: [{ index: 0, finish_reason: 'stop' }] }
      ])
    })

    // 1. Cloud provider transport redacts sensitive fields including current-turn toolResults
    const cloudProvider = createOpenAiChatCompletionsProvider({
      profile: { id: 'cloud-1', providerType: 'openai-chat', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
      apiKey: 'sk-cloud-secret-123456',
      fetchImpl,
      egressMode: 'cloud-redacted'
    })
    for await (const _ev of cloudProvider.createResponse({
      messages: [{
        role: 'user',
        content: {
          toolResults: [{ data: { 涉事单位: '绝密化工厂', 省份: '湖北省', apiKey: 'sk-inner-secret-987654', 直接原因: '阀门泄漏' } }]
        }
      }],
      tools: []
    })) { /* consume */ }

    const sentPayload = capturedBodies[0]
    expect(sentPayload).not.toContain('绝密化工厂')
    expect(sentPayload).not.toContain('湖北省')
    expect(sentPayload).not.toContain('sk-inner-secret-987654')
    expect(sentPayload).toContain('[REDACTED_ORGANIZATION]')
    expect(sentPayload).toContain('[REDACTED_LOCATION]')
    expect(sentPayload).toContain('[REDACTED_SECRET]')
    expect(sentPayload).toContain('阀门泄漏')

    // 2. cloud-blocked blocks cloud provider before fetchImpl is called
    const blockedFetch = vi.fn()
    const blockedProvider = createOpenAiResponsesProvider({
      profile: { id: 'cloud-2', providerType: 'openai-responses', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
      apiKey: 'sk-secret',
      fetchImpl: blockedFetch,
      egressMode: 'cloud-blocked'
    })
    let blockedErr = null
    try {
      for await (const _ev of blockedProvider.createResponse({ messages: [{ role: 'user', content: 'test' }], tools: [] })) { /* consume */ }
    } catch (err) {
      blockedErr = err
    }
    expect(blockedErr?.code).toBe(AGENT_ERROR_CODES.EGRESS_BLOCKED)
    expect(blockedFetch).not.toHaveBeenCalled()

    // 3. Legacy services/ai/responses.js redacts payload before direct fetch and enforces cloud-blocked
    const legacyBodies = []
    const legacyFetch = vi.fn(async (_url, init) => {
      legacyBodies.push(init.body)
      return {
        ok: true,
        status: 200,
        json: async () => ({ output_text: JSON.stringify({ summary: '脱敏摘要', rootCauses: [], recommendations: [] }) })
      }
    })
    const aiResponses = createAiResponses({
      getAllAccidents: () => [{
        id: 28,
        事故名称: '某反应釜泄漏',
        涉事单位: '机密石化公司',
        省份: '江苏省',
        直接原因: '法兰泄漏',
        间接原因: '巡检缺失'
      }],
      getAllRiskPoints: () => [],
      getAiConfig: () => ({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o', apiKey: 'sk-legacy-key-123456' }),
      normalizeCauseRecords: () => [],
      runPythonService: async () => ({}),
      getLegacyProviderResolver: () => null,
      egressMode: 'cloud-redacted',
      fetchImpl: legacyFetch
    })
    const traceResp = await aiResponses.createTraceAiResponse({ accidentId: 28 })
    expect(traceResp.source).toBe('llm')
    expect(legacyBodies[0]).not.toContain('机密石化公司')
    expect(legacyBodies[0]).not.toContain('江苏省')
    expect(legacyBodies[0]).toContain('[REDACTED_ORGANIZATION]')
    expect(legacyBodies[0]).toContain('法兰泄漏')

    // 4. Fetch timeout yields provider_error instead of hanging indefinitely
    const hangingFetch = vi.fn((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('Aborted')))
    }))
    const timedOutProvider = createOpenAiChatCompletionsProvider({
      profile: { id: 'p-timeout', providerType: 'openai-chat', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o' },
      apiKey: 'sk-key',
      fetchImpl: hangingFetch,
      timeoutMs: 30
    })
    const timeoutEvents = []
    for await (const ev of timedOutProvider.createResponse({ messages: [{ role: 'user', content: 'hi' }], tools: [] })) {
      timeoutEvents.push(ev)
    }
    expect(timeoutEvents.some((e) => e.type === 'provider_error' && /timed out/i.test(e.message))).toBe(true)
  })
})
