import { describe, expect, it, vi } from 'vitest'
import { ReadableStream } from 'node:stream/web'
import { createOpenAiResponsesProvider } from '../services/agent/provider/openaiResponses.js'

function makeSSEBody(frames) {
  const chunks = []
  for (const frame of frames) {
    const lines = []
    if (frame.event) lines.push(`event: ${frame.event}`)
    if (frame.data != null) lines.push(`data: ${JSON.stringify(frame.data)}`)
    chunks.push(lines.join('\n'))
  }
  return chunks.join('\n\n') + '\n\n'
}

function makeSSEResponse(frames, { status = 200, headers = {} } = {}) {
  const body = makeSSEBody(frames)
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
  providerType: 'openai-responses',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gpt-4o',
  secretRef: '',
  capabilityOverrides: {},
  isPrimary: true,
  isFallback: false,
  enabled: true
}

function makeProvider({ profile = DEFAULT_PROFILE, apiKey = 'sk-test', fetchImpl, capabilities } = {}) {
  return createOpenAiResponsesProvider({ profile, apiKey, fetchImpl, capabilities })
}

describe('openai responses provider — streaming', () => {
  it('emits normalized events for text deltas, tool calls, usage, and completion', async () => {
    const frames = [
      { event: 'response.created', data: { type: 'response.created' } },
      { event: 'response.output_text.delta', data: { type: 'response.output_text.delta', delta: 'Hello ' } },
      { event: 'response.output_text.delta', data: { type: 'response.output_text.delta', delta: 'World' } },
      { event: 'response.output_item.added', data: { type: 'response.output_item.added', item: { type: 'function_call', call_id: 'c1', name: 'accident_get' } } },
      { event: 'response.function_call_arguments.delta', data: { type: 'response.function_call_arguments.delta', item_id: 'c1', delta: '{"acci' } },
      { event: 'response.function_call_arguments.delta', data: { type: 'response.function_call_arguments.delta', item_id: 'c1', delta: 'dentId":28}' } },
      { event: 'response.function_call_arguments.done', data: { type: 'response.function_call_arguments.done', item_id: 'c1', arguments: '{"accidentId":28}' } },
      { event: 'response.completed', data: { type: 'response.completed', response: { usage: { input_tokens: 10, output_tokens: 5 } } } }
    ]

    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse(frames)))
    const provider = makeProvider({ fetchImpl })

    const events = await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: '分析事故 28' } }],
      tools: [],
      signal: undefined
    }))

    const types = events.map((e) => e.type)
    expect(types).toContain('response_started')
    expect(types).toContain('text_delta')
    expect(types.filter((t) => t === 'text_delta')).toHaveLength(2)
    expect(events.find((e) => e.type === 'text_delta' && e.delta === 'Hello ')).toBeTruthy()
    expect(types).toContain('tool_call_started')
    expect(types).toContain('tool_call_delta')
    expect(types).toContain('tool_call_completed')
    expect(types).toContain('usage')
    expect(types).toContain('response_completed')

    const completed = events.find((e) => e.type === 'tool_call_completed')
    expect(completed.callId).toBe('c1')
    expect(completed.arguments).toBe('{"accidentId":28}')

    const usage = events.find((e) => e.type === 'usage')
    expect(usage.usage).toEqual({ inputTokens: 10, outputTokens: 5 })
  })

  it('sends request to ${baseUrl}/responses', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse([
      { event: 'response.created', data: {} },
      { event: 'response.completed', data: { response: { usage: {} } } }
    ])))
    const provider = makeProvider({ fetchImpl })

    await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: []
    }))

    expect(fetchImpl).toHaveBeenCalledOnce()
    const [url, init] = fetchImpl.mock.calls[0]
    expect(String(url)).toBe('https://api.openai.com/v1/responses')
    expect(init.method).toBe('POST')
  })

  it('includes Authorization header with apiKey', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse([
      { event: 'response.created', data: {} },
      { event: 'response.completed', data: { response: { usage: {} } } }
    ])))
    const provider = makeProvider({ fetchImpl, apiKey: 'sk-secret' })

    await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: []
    }))

    const [, init] = fetchImpl.mock.calls[0]
    expect(init.headers.Authorization).toBe('Bearer sk-secret')
  })

  it('translates messages into input array', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse([
      { event: 'response.created', data: {} },
      { event: 'response.completed', data: { response: { usage: {} } } }
    ])))
    const provider = makeProvider({ fetchImpl })

    await collectEvents(provider.createResponse({
      messages: [
        { role: 'user', content: { text: '分析事故 28' } }
      ],
      tools: []
    }))

    const body = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(Array.isArray(body.input)).toBe(true)
    expect(body.input).toHaveLength(1)
    expect(body.input[0].role).toBe('user')
  })

  it('translates tool definitions to function format', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse([
      { event: 'response.created', data: {} },
      { event: 'response.completed', data: { response: { usage: {} } } }
    ])))
    const provider = makeProvider({ fetchImpl })

    await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: [{
        name: 'accident_get',
        description: '获取事故',
        inputSchema: { type: 'object', properties: { accidentId: { type: 'integer' } } }
      }]
    }))

    const body = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(body.tools).toHaveLength(1)
    expect(body.tools[0]).toEqual({
      type: 'function',
      name: 'accident_get',
      description: '获取事故',
      parameters: { type: 'object', properties: { accidentId: { type: 'integer' } } }
    })
  })

  it('omits tools when nativeToolCalling is false', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse([
      { event: 'response.created', data: {} },
      { event: 'response.completed', data: { response: { usage: {} } } }
    ])))
    const provider = makeProvider({
      fetchImpl,
      capabilities: { nativeToolCalling: false }
    })

    await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: [{ name: 'accident_get', description: 'd', inputSchema: {} }]
    }))

    const body = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(body.tools).toBeUndefined()
  })

  it('includes json_schema format only when jsonSchema capability is true', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse([
      { event: 'response.created', data: {} },
      { event: 'response.completed', data: { response: { usage: {} } } }
    ])))

    const providerWith = makeProvider({ fetchImpl, capabilities: { jsonSchema: true } })
    await collectEvents(providerWith.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: [],
      responseFormat: { type: 'json_schema', schema: { type: 'object' } }
    }))
    const bodyWith = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(bodyWith.text).toBeDefined()
    expect(bodyWith.text.format.type).toBe('json_schema')

    fetchImpl.mockClear()
    const providerWithout = makeProvider({ fetchImpl, capabilities: { jsonSchema: false } })
    await collectEvents(providerWithout.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: [],
      responseFormat: { type: 'json_schema', schema: { type: 'object' } }
    }))
    const bodyWithout = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(bodyWithout.text).toBeUndefined()
  })

  it('includes reasoning only when reasoningControl capability is true', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeSSEResponse([
      { event: 'response.created', data: {} },
      { event: 'response.completed', data: { response: { usage: {} } } }
    ])))

    const providerWith = makeProvider({ fetchImpl, capabilities: { reasoningControl: true } })
    await collectEvents(providerWith.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: [],
      reasoning: { effort: 'medium' }
    }))
    const bodyWith = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(bodyWith.reasoning).toEqual({ effort: 'medium' })

    fetchImpl.mockClear()
    const providerWithout = makeProvider({ fetchImpl, capabilities: { reasoningControl: false } })
    await collectEvents(providerWithout.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: [],
      reasoning: { effort: 'medium' }
    }))
    const bodyWithout = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(bodyWithout.reasoning).toBeUndefined()
  })
})

describe('openai responses provider — error handling', () => {
  it('emits provider_error with AGENT_PROVIDER_UNAVAILABLE on non-2xx', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeJsonResponse(
      { error: { message: 'rate limited' } },
      { status: 429, headers: { 'x-request-id': 'req-123' } }
    )))
    const provider = makeProvider({ fetchImpl })

    const events = await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: []
    }))

    const errorEvent = events.find((e) => e.type === 'provider_error')
    expect(errorEvent).toBeTruthy()
    expect(errorEvent.code).toBe('AGENT_PROVIDER_UNAVAILABLE')
    expect(errorEvent.message).toContain('rate limited')
  })

  it('never includes Authorization or upstream headers in the error', async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(makeJsonResponse(
      { error: { message: 'forbidden' } },
      { status: 403, headers: { 'x-sensitive': 'secret', 'x-request-id': 'req-456' } }
    )))
    const provider = makeProvider({ fetchImpl, apiKey: 'sk-secret' })

    const events = await collectEvents(provider.createResponse({
      messages: [{ role: 'user', content: { text: 'hi' } }],
      tools: []
    }))

    const errorEvent = events.find((e) => e.type === 'provider_error')
    expect(JSON.stringify(errorEvent)).not.toContain('sk-secret')
    expect(JSON.stringify(errorEvent)).not.toContain('x-sensitive')
    expect(JSON.stringify(errorEvent)).not.toContain('Authorization')
  })
})
