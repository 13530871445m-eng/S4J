import { describe, expect, it } from 'vitest'
import { AgentError, AGENT_ERROR_CODES } from '../services/agent/errors.js'
import { createMockProvider } from '../services/agent/provider/mock.js'

function defaultScript() {
  return [
    { type: 'tool_call_completed', callId: 'c1', name: 'accident_get', args: { accidentId: 28 } },
    { type: 'text_delta', text: '结论' },
    { type: 'response_completed', usage: { inputTokens: 10, outputTokens: 2 } }
  ]
}

async function collect(asyncIterable) {
  const events = []
  for await (const event of asyncIterable) events.push(event)
  return events
}

describe('mock provider capabilities', () => {
  it('reports the canonical capability set for tool-capable providers', () => {
    const provider = createMockProvider({ script: defaultScript() })
    expect(provider.getCapabilities()).toEqual({
      nativeToolCalling: true,
      parallelToolCalls: true,
      jsonSchema: true,
      streamingText: true,
      streamingToolArgs: true,
      reasoningControl: false,
      usageReporting: true,
      maxContextTokens: 128000
    })
  })

  it('honors explicit capability overrides for non-default providers', () => {
    const provider = createMockProvider({
      script: defaultScript(),
      capabilities: { nativeToolCalling: false, parallelToolCalls: false, jsonSchema: false, streamingText: true, streamingToolArgs: false, reasoningControl: false, usageReporting: false, maxContextTokens: 8192 }
    })
    expect(provider.getCapabilities().nativeToolCalling).toBe(false)
    expect(provider.getCapabilities().maxContextTokens).toBe(8192)
  })
})

describe('mock provider response stream', () => {
  it('prepends response_started and yields the script verbatim', async () => {
    const provider = createMockProvider({ script: defaultScript() })
    const events = await collect(provider.createResponse({ messages: [], tools: [] }))
    expect(events.map((event) => event.type)).toEqual(['response_started', 'tool_call_completed', 'text_delta', 'response_completed'])
    expect(events[0]).toMatchObject({ type: 'response_started' })
    expect(events[1]).toMatchObject({ type: 'tool_call_completed', callId: 'c1', name: 'accident_get', args: { accidentId: 28 } })
    expect(events[2]).toMatchObject({ type: 'text_delta', text: '结论' })
    expect(events[3]).toMatchObject({ type: 'response_completed', usage: { inputTokens: 10, outputTokens: 2 } })
  })

  it('defaults to a final response_completed when the script omits one', async () => {
    const provider = createMockProvider({ script: [{ type: 'text_delta', text: 'hello' }] })
    const events = await collect(provider.createResponse({ messages: [], tools: [] }))
    expect(events.map((event) => event.type)).toEqual(['response_started', 'text_delta', 'response_completed'])
    expect(events.at(-1).usage).toEqual({ inputTokens: 0, outputTokens: 0 })
  })

  it('does not emit a duplicate response_completed when one is already present', async () => {
    const provider = createMockProvider({ script: defaultScript() })
    const events = await collect(provider.createResponse({ messages: [], tools: [] }))
    const completed = events.filter((event) => event.type === 'response_completed')
    expect(completed).toHaveLength(1)
  })

  it('returns deep clones so consumers cannot mutate the script', async () => {
    const script = defaultScript()
    const provider = createMockProvider({ script })
    const first = await collect(provider.createResponse({ messages: [], tools: [] }))
    first[1].args.accidentId = 999
    first[2].text = 'tampered'
    const second = await collect(provider.createResponse({ messages: [], tools: [] }))
    expect(second[1].args).toEqual({ accidentId: 28 })
    expect(second[2].text).toBe('结论')
    expect(script[0].args).toEqual({ accidentId: 28 })
  })

  it('rejects unknown script event types at construction time', () => {
    expect(() => createMockProvider({ script: [{ type: 'thought', text: 'hidden' }] })).toThrow(AgentError)
  })

  it('throws AGENT_RUN_CANCELLED when the abort signal fires before streaming starts', async () => {
    const provider = createMockProvider({ script: defaultScript() })
    const controller = new AbortController()
    controller.abort()
    await expect(collect(provider.createResponse({ messages: [], tools: [], signal: controller.signal }))).rejects.toMatchObject({ code: AGENT_ERROR_CODES.RUN_CANCELLED })
  })

  it('throws AGENT_RUN_CANCELLED when the abort signal fires mid-stream', async () => {
    const provider = createMockProvider({
      script: [
        { type: 'text_delta', text: 'first' },
        { type: 'text_delta', text: 'second' },
        { type: 'response_completed', usage: { inputTokens: 1, outputTokens: 2 } }
      ],
      yieldDelayMs: 5
    })
    const controller = new AbortController()
    const iter = provider.createResponse({ messages: [], tools: [], signal: controller.signal })
    const collected = []
    let caughtError = null
    try {
      for await (const event of iter) {
        collected.push(event)
        if (collected.length === 2) controller.abort()
      }
    } catch (error) {
      caughtError = error
    }
    expect(caughtError).toMatchObject({ code: AGENT_ERROR_CODES.RUN_CANCELLED })
    expect(collected.at(-1).type).not.toBe('response_completed')
  })

  it('supports async iterables without a signal', async () => {
    const provider = createMockProvider({ script: [] })
    const events = await collect(provider.createResponse({ messages: [{ role: 'user', content: 'hi' }] }))
    expect(events.map((event) => event.type)).toEqual(['response_started', 'response_completed'])
  })
})
