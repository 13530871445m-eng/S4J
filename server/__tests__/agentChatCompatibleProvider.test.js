import { describe, expect, it, vi } from 'vitest'
import { ReadableStream } from 'node:stream/web'
import { createOpenAiChatCompletionsProvider } from '../services/agent/provider/openaiChatCompletions.js'
import { createOpenAiCompatibleProvider } from '../services/agent/provider/openaiCompatible.js'
import { createOllamaProvider } from '../services/agent/provider/ollama.js'

function makeChatSSEBody(chunks) {
  const lines = []
  for (const chunk of chunks) {
    lines.push(`data: ${JSON.stringify(chunk)}`)
  }
  lines.push('data: [DONE]')
  return lines.join('\n\n') + '\n\n'
}

function makeSSEResponse(chunks, { status = 200, headers = {} } = {}) {
  const body = makeChatSSEBody(chunks)
  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(body))
      controller.close()
    }
  })
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    body: stream,
    json: () => Promise.resolve({})
  }
}

function makeJsonResponse(data, { status = 200, headers = {} } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    body: null,
    json: () => Promise.resolve(data)
  }
}

async function collectEvents(gen) {
  const events = []
  for await (const event of gen) events.push(event)
  return events
}

const DEFAULT_PROFILE = {
  id: 'p1',
  name: 'test',
  providerType: 'openai-chat',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o',
  secretRef: '',
  capabilityOverrides: {},
  isPrimary: true,
  isFallback: false,
  enabled: true
}

describe('chat completions provider — streaming', () => {
  it('emits normalized events for text deltas', async () => {
    const chunks = [
      { choices: [{ index: 0, delta: { role: 'assistant', content: '' } }] },
      { choices: [{ index: 0, delta: { content: 'Hello ' } }] },
      { choices: [{ index: 0, delta: { content: 'World' } }] },
      { choices: [{ index: 0, finish_reason: 'stop' }] },
      { usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }
    ]
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse(chunks)))
    const provider = createOpenAiChatCompletionsProvider({ profile: DEFAULT_PROFILE, apiKey: 'sk-test', fetchImpl })

    const events = await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: []
    }))

    const textDeltas = events.filter((e) => e.type === 'text_delta')
    expect(textDeltas).toHaveLength(2)
    expect(textDeltas[0].delta).toBe('Hello ')
    expect(textDeltas[1].delta).toBe('World')
    expect(events.some((e) => e.type === 'response_started')).toBe(true)
    expect(events.some((e) => e.type === 'response_completed')).toBe(true)
    const usage = events.find((e) => e.type === 'usage')
    expect(usage.usage).toEqual({ inputTokens: 10, outputTokens: 5 })
  })

  it('merges tool calls with the same index', async () => {
    const chunks = [
      { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'accident_get', arguments: "{\"acc" } }] } }] },
      { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: "identId\":28}" } }] } }] },
      { choices: [{ index: 0, finish_reason: 'tool_calls' }] }
    ]
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse(chunks)))
    const provider = createOpenAiChatCompletionsProvider({ profile: DEFAULT_PROFILE, apiKey: 'sk-test', fetchImpl })

    const events = await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: [{ name: 'accident_get', description: 'd', inputSchema: {} }]
    }))

    const started = events.filter((e) => e.type === 'tool_call_started')
    expect(started).toHaveLength(1)
    expect(started[0].callId).toBe('call_1')
    expect(started[0].toolName).toBe('accident_get')

    const deltas = events.filter((e) => e.type === 'tool_call_delta')
    expect(deltas).toHaveLength(2)

    const completed = events.find((e) => e.type === 'tool_call_completed')
    expect(completed).toBeTruthy()
    expect(completed.callId).toBe('call_1')
    expect(completed.arguments).toBe('{"accidentId":28}')
  })

  it('sends request to ${baseUrl}/chat/completions', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse([
      { choices: [{ index: 0, delta: { content: 'ok' } }] },
      { choices: [{ index: 0, finish_reason: 'stop' }] }
    ])))
    const provider = createOpenAiChatCompletionsProvider({ profile: DEFAULT_PROFILE, apiKey: 'sk-test', fetchImpl })

    await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: []
    }))

    const [url] = fetchImpl.mock.calls[0]
    expect(String(url)).toBe('https://api.openai.com/v1/chat/completions')
  })

  it('translates tools to nested function format', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse([
      { choices: [{ index: 0, delta: { content: 'ok' } }] },
      { choices: [{ index: 0, finish_reason: 'stop' }] }
    ])))
    const provider = createOpenAiChatCompletionsProvider({ profile: DEFAULT_PROFILE, apiKey: 'sk-test', fetchImpl })

    await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: [{ name: 'accident_get', description: '获取事故', inputSchema: { type: 'object' } }]
    }))

    const body = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(body.tools).toHaveLength(1)
    expect(body.tools[0]).toEqual({
      type: 'function',
      function: {
        name: 'accident_get',
        description: '获取事故',
        parameters: { type: 'object' }
      }
    })
  })

  it('omits tools when nativeToolCalling is false', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse([
      { choices: [{ index: 0, delta: { content: 'ok' } }] },
      { choices: [{ index: 0, finish_reason: 'stop' }] }
    ])))
    const provider = createOpenAiChatCompletionsProvider({
      profile: { ...DEFAULT_PROFILE, capabilityOverrides: { nativeToolCalling: false } },
      apiKey: 'sk-test',
      fetchImpl
    })

    await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: [{ name: 'accident_get', description: 'd', inputSchema: {} }]
    }))

    const body = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(body.tools).toBeUndefined()
  })

  it('raises AGENT_PROVIDER_CAPABILITY_MISSING when model calls tools without nativeToolCalling', async () => {
    const chunks = [
      { choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'accident_get', arguments: '{}' } } ] } }] },
      { choices: [{ index: 0, finish_reason: 'tool_calls' }] }
    ]
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse(chunks)))
    const provider = createOpenAiChatCompletionsProvider({
      profile: { ...DEFAULT_PROFILE, capabilityOverrides: { nativeToolCalling: false } },
      apiKey: 'sk-test',
      fetchImpl
    })

    const events = await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: []
    }))

    const errorEvent = events.find((e) => e.type === 'provider_error')
    expect(errorEvent).toBeTruthy()
    expect(errorEvent.code).toBe('AGENT_PROVIDER_CAPABILITY_MISSING')
  })

  it('sanitizes non-2xx errors', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeJsonResponse(
      { error: { message: 'rate limited' } },
      { status: 429 }
    )))
    const provider = createOpenAiChatCompletionsProvider({ profile: DEFAULT_PROFILE, apiKey: 'sk-secret', fetchImpl })

    const events = await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: []
    }))

    const errorEvent = events.find((e) => e.type === 'provider_error')
    expect(errorEvent.code).toBe('AGENT_PROVIDER_UNAVAILABLE')
    expect(errorEvent.message).toContain('rate limited')
    expect(JSON.stringify(errorEvent)).not.toContain('sk-secret')
  })
})

describe('openai compatible provider', () => {
  it('wraps chat completions with capability overrides', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse([
      { choices: [{ index: 0, delta: { content: 'ok' } }] },
      { choices: [{ index: 0, finish_reason: 'stop' }] }
    ])))
    const profile = {
      ...DEFAULT_PROFILE,
      providerType: 'openai-compatible',
      baseUrl: 'https://api.together.xyz/v1',
      capabilityOverrides: { nativeToolCalling: false, jsonSchema: false }
    }
    const provider = createOpenAiCompatibleProvider({ profile, apiKey: 'sk-test', fetchImpl })

    await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: [{ name: 'accident_get', description: 'd', inputSchema: {} }]
    }))

    const body = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(body.tools).toBeUndefined()
    expect(String(fetchImpl.mock.calls[0][0])).toBe('https://api.together.xyz/v1/chat/completions')
  })
})

describe('ollama provider', () => {
  it('uses default base URL when profile has none', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse([
      { choices: [{ index: 0, delta: { content: 'ok' } }] },
      { choices: [{ index: 0, finish_reason: 'stop' }] }
    ])))
    const profile = {
      ...DEFAULT_PROFILE,
      providerType: 'ollama',
      baseUrl: '',
      model: 'llama3',
      capabilityOverrides: {}
    }
    const provider = createOllamaProvider({ profile, apiKey: '', fetchImpl })

    await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: []
    }))

    const [url] = fetchImpl.mock.calls[0]
    expect(String(url)).toBe('http://127.0.0.1:11434/v1/chat/completions')
  })

  it('does not send Authorization header when apiKey is empty', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse([
      { choices: [{ index: 0, delta: { content: 'ok' } }] },
      { choices: [{ index: 0, finish_reason: 'stop' }] }
    ])))
    const provider = createOllamaProvider({
      profile: { ...DEFAULT_PROFILE, providerType: 'ollama', baseUrl: '', model: 'llama3' },
      apiKey: '',
      fetchImpl
    })

    await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: []
    }))

    const headers = fetchImpl.mock.calls[0][1].headers
    expect(headers.Authorization).toBeUndefined()
  })

  it('marks provider as local', () => {
    const provider = createOllamaProvider({
      profile: { ...DEFAULT_PROFILE, providerType: 'ollama', baseUrl: '', model: 'llama3' },
      apiKey: '',
      fetchImpl: vi.fn()
    })
    expect(provider.local).toBe(true)
  })
})
