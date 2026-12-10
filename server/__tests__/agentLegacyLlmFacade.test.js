import { describe, expect, it, vi } from 'vitest'
import { callLegacyLlm } from '../services/agent/provider/legacyLlmFacade.js'
import { createMockProvider } from '../services/agent/provider/mock.js'

function makeProvider(events = []) {
  return {
    getCapabilities: () => ({
      nativeToolCalling: true,
      parallelToolCalls: true,
      jsonSchema: true,
      streamingText: true,
      streamingToolArgs: true,
      maxContextTokens: 128000
    }),
    createResponse: async function* ({ messages, tools }) {
      yield { type: 'response_started', timestamp: '2026-08-04T00:00:00Z' }
      for (const event of events) {
        yield event
      }
    }
  }
}

describe('callLegacyLlm', () => {
  it('collects text from the resolved provider', async () => {
    const provider = makeProvider([
      { type: 'text_delta', delta: 'Hello ' },
      { type: 'text_delta', delta: 'world' },
      { type: 'response_completed', usage: { inputTokens: 5, outputTokens: 2 }, finishReason: 'stop' }
    ])
    const providerResolver = () => provider

    const text = await callLegacyLlm({
      systemPrompt: 'system',
      userPrompt: 'user',
      providerResolver
    })

    expect(text).toBe('Hello world')
  })

  it('returns null when providerResolver is not a function', async () => {
    const text = await callLegacyLlm({
      systemPrompt: 'system',
      userPrompt: 'user',
      providerResolver: null
    })
    expect(text).toBeNull()
  })

  it('returns null when the resolver throws', async () => {
    const providerResolver = () => { throw new Error('no provider') }
    const text = await callLegacyLlm({
      systemPrompt: 'system',
      userPrompt: 'user',
      providerResolver
    })
    expect(text).toBeNull()
  })

  it('returns null when the resolver returns nullish', async () => {
    const providerResolver = () => null
    const text = await callLegacyLlm({
      systemPrompt: 'system',
      userPrompt: 'user',
      providerResolver
    })
    expect(text).toBeNull()
  })

  it('throws on provider_error events', async () => {
    const provider = makeProvider([
      { type: 'provider_error', code: 'AGENT_PROVIDER_UNAVAILABLE', message: 'upstream down' }
    ])
    const providerResolver = () => provider

    await expect(
      callLegacyLlm({ systemPrompt: 's', userPrompt: 'u', providerResolver })
    ).rejects.toThrow('upstream down')
  })

  it('returns null for empty text from a mock provider', async () => {
    const provider = createMockProvider({ script: [] })
    const providerResolver = () => provider

    const text = await callLegacyLlm({
      systemPrompt: 'system',
      userPrompt: 'user',
      providerResolver
    })

    expect(text).toBeNull()
  })

  it('passes system and user prompts as messages to the provider', async () => {
    let receivedMessages = null
    const provider = {
      getCapabilities: () => ({ nativeToolCalling: true, maxContextTokens: 128000 }),
      createResponse: async function* ({ messages }) {
        receivedMessages = messages
        yield { type: 'response_started' }
        yield { type: 'text_delta', delta: 'ok' }
        yield { type: 'response_completed', finishReason: 'stop' }
      }
    }
    const providerResolver = () => provider

    await callLegacyLlm({
      systemPrompt: 'You are helpful.',
      userPrompt: 'Say ok',
      providerResolver
    })

    expect(receivedMessages).toHaveLength(2)
    expect(receivedMessages[0]).toEqual({ role: 'system', content: 'You are helpful.' })
    expect(receivedMessages[1]).toEqual({ role: 'user', content: 'Say ok' })
  })
})
