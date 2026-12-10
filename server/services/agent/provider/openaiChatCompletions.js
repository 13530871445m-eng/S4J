import { normalizeCapabilities } from './capabilities.js'
import { AgentError, AGENT_ERROR_CODES } from '../errors.js'

const DEFAULT_FETCH = typeof fetch !== 'undefined' ? fetch : null

const PROVIDER_DEFAULT_CAPABILITIES = {
  nativeToolCalling: true,
  parallelToolCalls: false,
  jsonSchema: false,
  streamingText: true,
  streamingToolArgs: false,
  reasoningControl: false,
  usageReporting: true,
  maxContextTokens: 32768
}

function translateMessage(message) {
  if (!message || typeof message !== 'object') return null
  const role = message.role === 'assistant' ? 'assistant' : message.role === 'system' ? 'system' : 'user'
  const content = message.content
  if (typeof content === 'string') return { role, content }
  if (content && typeof content === 'object') {
    if (typeof content.text === 'string') return { role, content: content.text }
    return { role, content: JSON.stringify(content) }
  }
  return { role, content: '' }
}

function translateTool(tool) {
  return {
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description || '',
      parameters: tool.inputSchema || { type: 'object', properties: {} }
    }
  }
}

function parseSSEData(line) {
  const dataStr = line.startsWith('data:') ? line.slice(5).trim() : null
  if (!dataStr || dataStr === '[DONE]') return null
  try {
    return JSON.parse(dataStr)
  } catch {
    return null
  }
}

export function createOpenAiChatCompletionsProvider({ profile, apiKey, fetchImpl, capabilities } = {}) {
  if (!profile) throw new TypeError('profile is required')
  const fetchFn = fetchImpl || DEFAULT_FETCH
  if (typeof fetchFn !== 'function') throw new TypeError('fetchImpl is required')

  const caps = normalizeCapabilities({ ...PROVIDER_DEFAULT_CAPABILITIES, ...(profile.capabilityOverrides || {}), ...(capabilities || {}) })

  function getCapabilities() {
    return caps
  }

  async function* createResponse({ messages = [], tools = [], signal, metadata = {} } = {}) {
    if (signal?.aborted) {
      throw new AgentError(AGENT_ERROR_CODES.RUN_CANCELLED, '运行已被取消。', { statusCode: 499 })
    }

    const url = `${profile.baseUrl.replace(/\/$/, '')}/chat/completions`
    const translatedMessages = messages.map(translateMessage).filter(Boolean)
    const body = {
      model: profile.model,
      messages: translatedMessages,
      stream: true
    }

    if (caps.nativeToolCalling && tools.length > 0) {
      body.tools = tools.map(translateTool)
    }

    const headers = { 'Content-Type': 'application/json' }
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`

    let response
    try {
      response = await fetchFn(url, { method: 'POST', headers, body: JSON.stringify(body), signal })
    } catch (error) {
      if (signal?.aborted) {
        throw new AgentError(AGENT_ERROR_CODES.RUN_CANCELLED, '运行已被取消。', { statusCode: 499 })
      }
      yield { type: 'provider_error', code: 'AGENT_PROVIDER_UNAVAILABLE', message: error?.message || 'Network error' }
      return
    }

    if (!response.ok) {
      let message = `Provider returned ${response.status}`
      try {
        const errorBody = await response.json()
        if (errorBody?.error?.message) message = errorBody.error.message
      } catch { /* ignore parse failure */ }
      yield { type: 'provider_error', code: 'AGENT_PROVIDER_UNAVAILABLE', message }
      return
    }

    if (!response.body) {
      yield { type: 'provider_error', code: 'AGENT_PROVIDER_UNAVAILABLE', message: 'No response body' }
      return
    }

    yield { type: 'response_started', timestamp: new Date().toISOString() }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    const toolCallAccumulators = new Map()
    let emittedStartedFor = new Set()

    try {
      while (true) {
        if (signal?.aborted) {
          throw new AgentError(AGENT_ERROR_CODES.RUN_CANCELLED, '运行已被取消。', { statusCode: 499 })
        }

        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const frames = buffer.split('\n\n')
        buffer = frames.pop() || ''

        for (const frameText of frames) {
          if (!frameText.trim()) continue
          const lines = frameText.split('\n')
          for (const line of lines) {
            if (!line.startsWith('data:')) continue
            const chunk = parseSSEData(line)
            if (!chunk) continue

            const choice = chunk.choices?.[0]
            if (!choice) {
              // Usage-only chunk (no choices)
              if (chunk.usage) {
                yield {
                  type: 'usage',
                  usage: {
                    inputTokens: chunk.usage.prompt_tokens || 0,
                    outputTokens: chunk.usage.completion_tokens || 0
                  }
                }
              }
              continue
            }

            const delta = choice.delta || {}

            // Text content
            if (typeof delta.content === 'string' && delta.content.length > 0) {
              yield { type: 'text_delta', delta: delta.content }
            }

            // Tool calls
            if (Array.isArray(delta.tool_calls)) {
              if (!caps.nativeToolCalling) {
                yield {
                  type: 'provider_error',
                  code: 'AGENT_PROVIDER_CAPABILITY_MISSING',
                  message: 'Provider does not support native tool calling'
                }
                return
              }

              for (const tc of delta.tool_calls) {
                const idx = tc.index ?? 0
                let acc = toolCallAccumulators.get(idx)
                if (!acc) {
                  acc = { callId: '', toolName: '', argsBuffer: '' }
                  toolCallAccumulators.set(idx, acc)
                }
                if (tc.id) acc.callId = tc.id
                if (tc.function?.name) acc.toolName = tc.function.name
                if (tc.function?.arguments) {
                  acc.argsBuffer += tc.function.arguments
                  if (!emittedStartedFor.has(idx)) {
                    emittedStartedFor.add(idx)
                    yield { type: 'tool_call_started', callId: acc.callId, toolName: acc.toolName }
                  }
                  yield { type: 'tool_call_delta', callId: acc.callId, delta: tc.function.arguments }
                }
              }
            }

            // Finish reason
            if (choice.finish_reason) {
              // Emit completed for all accumulated tool calls
              if (choice.finish_reason === 'tool_calls') {
                for (const [idx, acc] of toolCallAccumulators) {
                  yield { type: 'tool_call_completed', callId: acc.callId, arguments: acc.argsBuffer }
                }
              }
              // Usage may come in the final chunk
              if (chunk.usage) {
                yield {
                  type: 'usage',
                  usage: {
                    inputTokens: chunk.usage.prompt_tokens || 0,
                    outputTokens: chunk.usage.completion_tokens || 0
                  }
                }
              }
              yield { type: 'response_completed', finishReason: choice.finish_reason }
            }
          }
        }
      }
    } catch (error) {
      if (error?.code === AGENT_ERROR_CODES.RUN_CANCELLED) throw error
      yield { type: 'provider_error', code: 'AGENT_PROVIDER_UNAVAILABLE', message: error?.message || 'Stream error' }
      return
    } finally {
      try { reader.releaseLock() } catch { /* already released */ }
    }
  }

  return { getCapabilities, createResponse }
}
