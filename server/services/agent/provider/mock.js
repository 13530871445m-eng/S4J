import { AgentError, AGENT_ERROR_CODES } from '../errors.js'

const DEFAULT_CAPABILITIES = Object.freeze({
  nativeToolCalling: true,
  parallelToolCalls: true,
  jsonSchema: true,
  streamingText: true,
  streamingToolArgs: true,
  reasoningControl: false,
  usageReporting: true,
  maxContextTokens: 128000
})

const ALLOWED_EVENT_TYPES = new Set([
  'response_started',
  'tool_call_started',
  'tool_call_completed',
  'tool_call_failed',
  'text_delta',
  'citation_update',
  'artifact_ready',
  'ui_intent',
  'response_completed',
  'response_failed'
])

function clone(value) {
  if (typeof structuredClone === 'function') return structuredClone(value)
  return JSON.parse(JSON.stringify(value))
}

function validateScript(script) {
  if (!Array.isArray(script)) {
    throw new AgentError(AGENT_ERROR_CODES.TOOL_INPUT_INVALID, 'Mock Provider 脚本必须是数组。', { statusCode: 400 })
  }
  for (const [index, event] of script.entries()) {
    if (!event || typeof event !== 'object' || typeof event.type !== 'string' || !ALLOWED_EVENT_TYPES.has(event.type)) {
      throw new AgentError(
        AGENT_ERROR_CODES.TOOL_INPUT_INVALID,
        `Mock Provider 脚本第 ${index + 1} 项事件类型不合法：${event?.type}`,
        { statusCode: 400, details: { index, event } }
      )
    }
  }
}

function defaultCompletedEvent() {
  return { type: 'response_completed', usage: { inputTokens: 0, outputTokens: 0 } }
}

export function createMockProvider({ script = [], capabilities, yieldDelayMs = 0 } = {}) {
  const normalizedScript = Array.isArray(script) ? script.map(clone) : []
  validateScript(normalizedScript)

  const mergedCapabilities = Object.freeze({ ...DEFAULT_CAPABILITIES, ...(capabilities || {}) })
  const delay = Math.max(0, Number(yieldDelayMs) || 0)

  function getCapabilities() {
    return mergedCapabilities
  }

  function checkSignal(signal) {
    if (signal?.aborted) {
      throw new AgentError(AGENT_ERROR_CODES.RUN_CANCELLED, '运行已被取消。', { statusCode: 499 })
    }
  }

  async function* createResponse({ messages, tools, signal, metadata } = {}) {
    checkSignal(signal)

    yield { type: 'response_started', timestamp: new Date().toISOString() }

    let producedCompleted = false
    for (const event of normalizedScript) {
      checkSignal(signal)
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
      const cloned = clone(event)
      if (cloned.type === 'response_completed') producedCompleted = true
      yield cloned
      checkSignal(signal)
    }

    if (!producedCompleted) {
      yield defaultCompletedEvent()
    }
  }

  return { getCapabilities, createResponse }
}
