import { describe, expect, it } from 'vitest'
import { normalizeCapabilities } from '../services/agent/provider/capabilities.js'
import { assertProviderEvent, collectProviderResponse } from '../services/agent/provider/normalize.js'

describe('normalizeCapabilities', () => {
  it('returns full defaults when no input is given', () => {
    expect(normalizeCapabilities()).toEqual({
      nativeToolCalling: false,
      parallelToolCalls: false,
      jsonSchema: false,
      streamingText: false,
      streamingToolArgs: false,
      reasoningControl: false,
      usageReporting: false,
      maxContextTokens: 32768
    })
  })

  it('merges provided overrides and fills the rest with defaults', () => {
    expect(normalizeCapabilities({ nativeToolCalling: true })).toEqual({
      nativeToolCalling: true,
      parallelToolCalls: false,
      jsonSchema: false,
      streamingText: false,
      streamingToolArgs: false,
      reasoningControl: false,
      usageReporting: false,
      maxContextTokens: 32768
    })
  })

  it('respects all overrides', () => {
    const caps = normalizeCapabilities({
      nativeToolCalling: true,
      parallelToolCalls: true,
      jsonSchema: true,
      streamingText: true,
      streamingToolArgs: true,
      reasoningControl: true,
      usageReporting: true,
      maxContextTokens: 128000
    })
    expect(caps).toEqual({
      nativeToolCalling: true,
      parallelToolCalls: true,
      jsonSchema: true,
      streamingText: true,
      streamingToolArgs: true,
      reasoningControl: true,
      usageReporting: true,
      maxContextTokens: 128000
    })
  })

  it('ignores unknown keys', () => {
    const caps = normalizeCapabilities({ nativeToolCalling: true, unknownKey: true })
    expect(caps).not.toHaveProperty('unknownKey')
  })

  it('coerces maxContextTokens to a positive integer', () => {
    expect(normalizeCapabilities({ maxContextTokens: 0 }).maxContextTokens).toBe(32768)
    expect(normalizeCapabilities({ maxContextTokens: -1 }).maxContextTokens).toBe(32768)
    expect(normalizeCapabilities({ maxContextTokens: '64000' }).maxContextTokens).toBe(64000)
  })

  it('freezes the result', () => {
    const caps = normalizeCapabilities({ nativeToolCalling: true })
    expect(Object.isFrozen(caps)).toBe(true)
  })
})

describe('assertProviderEvent', () => {
  it('accepts all allowed event types', () => {
    const allowed = [
      { type: 'response_started' },
      { type: 'text_delta', delta: 'hello' },
      { type: 'tool_call_started', callId: 'c1', toolName: 'accident_get' },
      { type: 'tool_call_delta', callId: 'c1', delta: '{"acci' },
      { type: 'tool_call_completed', callId: 'c1', arguments: '{"accidentId":28}' },
      { type: 'usage', usage: { inputTokens: 10, outputTokens: 20 } },
      { type: 'response_completed', finishReason: 'stop' },
      { type: 'provider_error', code: 'AGENT_PROVIDER_UNAVAILABLE', message: 'timeout' }
    ]
    for (const event of allowed) {
      expect(() => assertProviderEvent(event)).not.toThrow()
    }
  })

  it('rejects unknown event types that could carry hidden reasoning', () => {
    expect(() => assertProviderEvent({ type: 'thought', text: 'hidden' })).toThrow()
    expect(() => assertProviderEvent({ type: 'reasoning', content: 'secret' })).toThrow()
    expect(() => assertProviderEvent({ type: 'internal_log', data: {} })).toThrow()
  })

  it('rejects events without a type', () => {
    expect(() => assertProviderEvent({ delta: 'hello' })).toThrow()
    expect(() => assertProviderEvent(null)).toThrow()
    expect(() => assertProviderEvent(undefined)).toThrow()
  })
})

describe('collectProviderResponse', () => {
  it('collects text deltas into a single string', async () => {
    async function* events() {
      yield { type: 'response_started' }
      yield { type: 'text_delta', delta: 'Hello ' }
      yield { type: 'text_delta', delta: 'World' }
      yield { type: 'response_completed', finishReason: 'stop' }
    }
    const result = await collectProviderResponse(events())
    expect(result.text).toBe('Hello World')
    expect(result.finishReason).toBe('stop')
  })

  it('parses tool arguments once at tool_call_completed', async () => {
    async function* events() {
      yield { type: 'response_started' }
      yield { type: 'tool_call_started', callId: 'c1', toolName: 'accident_get' }
      yield { type: 'tool_call_delta', callId: 'c1', delta: '{"acci' }
      yield { type: 'tool_call_delta', callId: 'c1', delta: 'dentId":28}' }
      yield { type: 'tool_call_completed', callId: 'c1', arguments: '{"accidentId":28}' }
      yield { type: 'response_completed', finishReason: 'tool_calls' }
    }
    const result = await collectProviderResponse(events())
    expect(result.toolCalls).toHaveLength(1)
    expect(result.toolCalls[0]).toEqual({
      callId: 'c1',
      toolName: 'accident_get',
      arguments: { accidentId: 28 }
    })
    expect(result.finishReason).toBe('tool_calls')
  })

  it('handles multiple tool calls', async () => {
    async function* events() {
      yield { type: 'tool_call_started', callId: 'c1', toolName: 'accident_get' }
      yield { type: 'tool_call_completed', callId: 'c1', arguments: '{"accidentId":28}' }
      yield { type: 'tool_call_started', callId: 'c2', toolName: 'accident_search' }
      yield { type: 'tool_call_completed', callId: 'c2', arguments: '{"keyword":"泄漏"}' }
      yield { type: 'response_completed', finishReason: 'tool_calls' }
    }
    const result = await collectProviderResponse(events())
    expect(result.toolCalls).toHaveLength(2)
    expect(result.toolCalls[0].callId).toBe('c1')
    expect(result.toolCalls[1].callId).toBe('c2')
  })

  it('captures usage from usage event', async () => {
    async function* events() {
      yield { type: 'text_delta', delta: 'ok' }
      yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 50 } }
      yield { type: 'response_completed', finishReason: 'stop' }
    }
    const result = await collectProviderResponse(events())
    expect(result.usage).toEqual({ inputTokens: 100, outputTokens: 50 })
  })

  it('captures usage from response_completed when no usage event', async () => {
    async function* events() {
      yield { type: 'text_delta', delta: 'ok' }
      yield { type: 'response_completed', finishReason: 'stop', usage: { inputTokens: 10, outputTokens: 5 } }
    }
    const result = await collectProviderResponse(events())
    expect(result.usage).toEqual({ inputTokens: 10, outputTokens: 5 })
  })

  it('returns error finishReason on provider_error', async () => {
    async function* events() {
      yield { type: 'text_delta', delta: 'partial' }
      yield { type: 'provider_error', code: 'AGENT_PROVIDER_UNAVAILABLE', message: 'timeout' }
    }
    const result = await collectProviderResponse(events())
    expect(result.finishReason).toBe('error')
    expect(result.text).toBe('partial')
    expect(result.error).toEqual({ code: 'AGENT_PROVIDER_UNAVAILABLE', message: 'timeout' })
  })

  it('returns empty text when no text deltas', async () => {
    async function* events() {
      yield { type: 'response_completed', finishReason: 'stop' }
    }
    const result = await collectProviderResponse(events())
    expect(result.text).toBe('')
    expect(result.toolCalls).toEqual([])
  })

  it('treats malformed tool arguments as raw string', async () => {
    async function* events() {
      yield { type: 'tool_call_started', callId: 'c1', toolName: 'bad_tool' }
      yield { type: 'tool_call_completed', callId: 'c1', arguments: 'not json{' }
      yield { type: 'response_completed', finishReason: 'tool_calls' }
    }
    const result = await collectProviderResponse(events())
    expect(result.toolCalls[0].arguments).toBe('not json{')
  })
})
