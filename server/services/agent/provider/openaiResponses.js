import { normalizeCapabilities } from './capabilities.js'
import { AgentError, AGENT_ERROR_CODES } from '../errors.js'

const DEFAULT_FETCH = typeof fetch !== 'undefined' ? fetch : null

const PROVIDER_DEFAULT_CAPABILITIES = {
  nativeToolCalling: true,
  parallelToolCalls: true,
  jsonSchema: true,
  streamingText: true,
  streamingToolArgs: true,
  reasoningControl: false,
  usageReporting: true,
  maxContextTokens: 128000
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
    name: tool.name,
    description: tool.description || '',
    parameters: tool.inputSchema || { type: 'object', properties: {} }
  }
}

function parseSSEFrame(frame) {
  const lines = frame.split('\n')
  let event = null
  let dataStr = null
  for (const line of lines) {
    if (line.startsWith('event:')) {
      event = line.slice(6).trim()
    } else if (line.startsWith('data:')) {
      dataStr = line.slice(5).trim()
    }
  }
  if (!dataStr) return null
  try {
    return { event, data: JSON.parse(dataStr) }
  } catch {
    return null
  }
}

export function createOpenAiResponsesProvider({ profile, apiKey, fetchImpl, capabilities } = {}) {
  if (!profile) throw new TypeError('profile is required')
  const fetchFn = fetchImpl || DEFAULT_FETCH
  if (typeof fetchFn !== 'function') throw new TypeError('fetchImpl is required')

  const caps = normalizeCapabilities({ ...PROVIDER_DEFAULT_CAPABILITIES, ...(profile.capabilityOverrides || {}), ...(capabilities || {}) })

  function getCapabilities() {
    return caps
  }

  async function* createResponse({ messages = [], tools = [], signal, metadata = {}, responseFormat, reasoning } = {}) {
    if (signal?.aborted) {
      throw new AgentError(AGENT_ERROR_CODES.RUN_CANCELLED, '运行已被取消。', { statusCode: 499 })
    }

    const url = `${profile.baseUrl.replace(/\/$/, '')}/responses`
    const input = messages.map(translateMessage).filter(Boolean)
    const body = {
      model: profile.model,
      input,
      stream: true
    }

    if (caps.nativeToolCalling && tools.length > 0) {
      body.tools = tools.map(translateTool)
    }

    if (caps.jsonSchema && responseFormat) {
      body.text = { format: responseFormat }
    }

    if (caps.reasoningControl && reasoning) {
      body.reasoning = reasoning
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
    const pendingCalls = new Map()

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
          const parsed = parseSSEFrame(frameText)
          if (!parsed) continue

          const { event, data } = parsed

          if (event === 'response.output_text.delta' || data?.type === 'response.output_text.delta') {
            const delta = data.delta || ''
            if (delta) yield { type: 'text_delta', delta }
          } else if (event === 'response.output_item.added' || data?.type === 'response.output_item.added') {
            const item = data.item || {}
            if (item.type === 'function_call') {
              const callId = item.call_id || ''
              pendingCalls.set(callId, { callId, toolName: item.name || '' })
              yield { type: 'tool_call_started', callId, toolName: item.name || '' }
            }
          } else if (event === 'response.function_call_arguments.delta' || data?.type === 'response.function_call_arguments.delta') {
            const callId = data.item_id || data.call_id || ''
            const delta = data.delta || ''
            if (callId && delta) yield { type: 'tool_call_delta', callId, delta }
          } else if (event === 'response.function_call_arguments.done' || data?.type === 'response.function_call_arguments.done') {
            const callId = data.item_id || data.call_id || ''
            const args = data.arguments || ''
            yield { type: 'tool_call_completed', callId, arguments: args }
          } else if (event === 'response.completed' || data?.type === 'response.completed') {
            const usage = data?.response?.usage
            if (usage) {
              yield {
                type: 'usage',
                usage: {
                  inputTokens: usage.input_tokens || usage.inputTokens || 0,
                  outputTokens: usage.output_tokens || usage.outputTokens || 0
                }
              }
            }
            yield { type: 'response_completed', finishReason: 'stop' }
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

    // If no response_completed was emitted, emit one
    // (the stream ended without an explicit completion event)
  }

  return { getCapabilities, createResponse }
}
