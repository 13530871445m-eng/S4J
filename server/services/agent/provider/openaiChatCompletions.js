import { normalizeCapabilities } from './capabilities.js'
import { parseAnswerEnvelope } from './normalize.js'
import { sanitizeMessagesForTransport } from '../egressSanitizer.js'
import { AgentError, AGENT_ERROR_CODES } from '../errors.js'

const DEFAULT_FETCH = typeof fetch !== 'undefined' ? fetch : null
export const DEFAULT_PROVIDER_TIMEOUT_MS = 60000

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

function resolveTimeoutMs(timeoutMs) {
  const candidate = Number(timeoutMs ?? process.env.S4J_LLM_TIMEOUT_MS ?? DEFAULT_PROVIDER_TIMEOUT_MS)
  return Number.isFinite(candidate) && candidate > 0 ? candidate : DEFAULT_PROVIDER_TIMEOUT_MS
}

export function createOpenAiChatCompletionsProvider({
  profile,
  apiKey,
  fetchImpl,
  capabilities,
  egressMode,
  timeoutMs
} = {}) {
  if (!profile) throw new TypeError('profile is required')
  const fetchFn = fetchImpl || DEFAULT_FETCH
  if (typeof fetchFn !== 'function') throw new TypeError('fetchImpl is required')

  const caps = normalizeCapabilities({ ...PROVIDER_DEFAULT_CAPABILITIES, ...(profile.capabilityOverrides || {}), ...(capabilities || {}) })

  function getCapabilities() {
    return caps
  }

  async function* createResponse({ messages = [], tools = [], signal, metadata = {}, egressMode: callEgressMode, timeoutMs: callTimeoutMs } = {}) {
    if (signal?.aborted) {
      throw new AgentError(AGENT_ERROR_CODES.RUN_CANCELLED, '运行已被取消。', { statusCode: 499 })
    }

    const sanitizedMessages = sanitizeMessagesForTransport(messages, {
      providerType: profile.providerType,
      baseUrl: profile.baseUrl,
      egressMode: callEgressMode ?? egressMode
    })

    const url = `${profile.baseUrl.replace(/\/$/, '')}/chat/completions`
    const translatedMessages = sanitizedMessages.map(translateMessage).filter(Boolean)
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

    const effectiveTimeoutMs = resolveTimeoutMs(callTimeoutMs ?? timeoutMs)
    const requestController = new AbortController()
    let timedOut = false
    const onCallerAbort = () => requestController.abort()
    if (signal) {
      signal.addEventListener('abort', onCallerAbort, { once: true })
    }
    const timer = setTimeout(() => {
      timedOut = true
      requestController.abort()
    }, effectiveTimeoutMs)
    if (typeof timer.unref === 'function') timer.unref()

    const cleanupTimeout = () => {
      clearTimeout(timer)
      if (signal) signal.removeEventListener('abort', onCallerAbort)
    }

    let response
    try {
      response = await fetchFn(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: requestController.signal
      })
    } catch (error) {
      cleanupTimeout()
      if (signal?.aborted) {
        throw new AgentError(AGENT_ERROR_CODES.RUN_CANCELLED, '运行已被取消。', { statusCode: 499 })
      }
      if (timedOut) {
        yield {
          type: 'provider_error',
          code: 'AGENT_PROVIDER_UNAVAILABLE',
          message: `Provider request timed out after ${effectiveTimeoutMs}ms`
        }
        return
      }
      yield { type: 'provider_error', code: 'AGENT_PROVIDER_UNAVAILABLE', message: error?.message || 'Network error' }
      return
    }

    if (!response.ok) {
      cleanupTimeout()
      let message = `Provider returned ${response.status}`
      try {
        const errorBody = await response.json()
        if (errorBody?.error?.message) message = errorBody.error.message
      } catch { /* ignore parse failure */ }
      yield { type: 'provider_error', code: 'AGENT_PROVIDER_UNAVAILABLE', message }
      return
    }

    if (!response.body) {
      cleanupTimeout()
      yield { type: 'provider_error', code: 'AGENT_PROVIDER_UNAVAILABLE', message: 'No response body' }
      return
    }

    yield { type: 'response_started', timestamp: new Date().toISOString() }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let accumulatedText = ''
    let completedEmitted = false
    const toolCallAccumulators = new Map()
    const emittedStartedFor = new Set()
    const expectEnvelope = metadata?.expectEnvelope === true

    const buildCompletedEvent = (finishReason) => {
      const envelope = parseAnswerEnvelope(accumulatedText, { allowPlainTextFallback: expectEnvelope })
      return envelope
        ? { type: 'response_completed', finishReason, envelope }
        : { type: 'response_completed', finishReason }
    }

    try {
      while (true) {
        if (signal?.aborted) {
          throw new AgentError(AGENT_ERROR_CODES.RUN_CANCELLED, '运行已被取消。', { statusCode: 499 })
        }
        if (timedOut) {
          yield {
            type: 'provider_error',
            code: 'AGENT_PROVIDER_UNAVAILABLE',
            message: `Provider stream timed out after ${effectiveTimeoutMs}ms`
          }
          return
        }

        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const frames = buffer.split(/\r?\n\r?\n/)
        buffer = frames.pop() || ''

        for (const frameText of frames) {
          if (!frameText.trim()) continue
          const lines = frameText.split(/\r?\n/)
          for (const line of lines) {
            if (!line.startsWith('data:')) continue
            const chunk = parseSSEData(line)
            if (!chunk) continue

            const choice = chunk.choices?.[0]
            if (!choice) {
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

            if (typeof delta.content === 'string' && delta.content.length > 0) {
              accumulatedText += delta.content
              yield { type: 'text_delta', delta: delta.content }
            }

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

            if (choice.finish_reason) {
              if (choice.finish_reason === 'tool_calls') {
                for (const [, acc] of toolCallAccumulators) {
                  yield { type: 'tool_call_completed', callId: acc.callId, arguments: acc.argsBuffer }
                }
              }
              if (chunk.usage) {
                yield {
                  type: 'usage',
                  usage: {
                    inputTokens: chunk.usage.prompt_tokens || 0,
                    outputTokens: chunk.usage.completion_tokens || 0
                  }
                }
              }
              completedEmitted = true
              yield buildCompletedEvent(choice.finish_reason)
            }
          }
        }
      }

      if (!completedEmitted) {
        completedEmitted = true
        yield buildCompletedEvent('stop')
      }
    } catch (error) {
      if (error?.code === AGENT_ERROR_CODES.RUN_CANCELLED || signal?.aborted) {
        throw new AgentError(AGENT_ERROR_CODES.RUN_CANCELLED, '运行已被取消。', { statusCode: 499 })
      }
      if (timedOut) {
        yield {
          type: 'provider_error',
          code: 'AGENT_PROVIDER_UNAVAILABLE',
          message: `Provider stream timed out after ${effectiveTimeoutMs}ms`
        }
        return
      }
      yield { type: 'provider_error', code: 'AGENT_PROVIDER_UNAVAILABLE', message: error?.message || 'Stream error' }
      return
    } finally {
      cleanupTimeout()
      try { reader.releaseLock() } catch { /* already released */ }
    }
  }

  return { getCapabilities, createResponse }
}
